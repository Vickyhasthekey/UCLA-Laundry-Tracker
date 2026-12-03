// DynamoDB access for the staff API. Attribute names match Grace's backend (backend/src/db/dynamodb.ts).
import { GetCommand, PutCommand, QueryCommand, ScanCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';

const conditionFailed = error => error?.name === 'ConditionalCheckFailedException';

async function all(db, Command, input) {
  const items = [];
  let ExclusiveStartKey;
  do {
    const page = await db.send(new Command({ ...input, ExclusiveStartKey }));
    items.push(...(page.Items ?? []));
    ExclusiveStartKey = page.LastEvaluatedKey;
  } while (ExclusiveStartKey);
  return items;
}

/** Shared with the tips Lambda (infra/features), which reads archiveDays for its report counts. */
export const SETTINGS_KEY = 'settings:staff';

export function createStore({ db, tables }) {
  const machineKey = m => ({ roomId: m.roomId, machineId: m.machineId });
  const reportKey = r => ({ machineId: r.machineId, reportKey: r.reportKey });

  async function update(input) {
    try {
      return (await db.send(new UpdateCommand({ ...input, ReturnValues: 'ALL_NEW' }))).Attributes;
    } catch (error) {
      if (conditionFailed(error)) return null;
      throw error;
    }
  }

  return {
    async getRoom(roomId) {
      return (await db.send(new GetCommand({ TableName: tables.rooms, Key: { roomId }, ConsistentRead: true }))).Item ?? null;
    },

    listMachines(roomId) {
      return all(db, QueryCommand, {
        TableName: tables.machines, KeyConditionExpression: 'roomId = :roomId',
        ExpressionAttributeValues: { ':roomId': roomId }, ConsistentRead: true,
      });
    },

    async findMachine(code) {
      const result = await db.send(new QueryCommand({
        TableName: tables.machines, IndexName: 'ByCode', KeyConditionExpression: '#code = :code',
        ExpressionAttributeNames: { '#code': 'code' }, ExpressionAttributeValues: { ':code': code }, Limit: 2,
      }));
      if ((result.Items?.length ?? 0) > 1) throw new Error('Duplicate machine code');
      const indexed = result.Items?.[0];
      if (!indexed) return null;
      const current = await db.send(new GetCommand({ TableName: tables.machines, Key: machineKey(indexed), ConsistentRead: true }));
      return current.Item ?? null;
    },

    /** SET only; nulls are stored as NULL (not removed) so the seed's if_not_exists never restores them. */
    updateMachine(machine, set) {
      const names = {}, values = {};
      const parts = Object.entries(set).map(([key, value], i) => {
        names['#f' + i] = key;
        values[':v' + i] = value;
        return `#f${i} = :v${i}`;
      });
      return update({
        TableName: tables.machines, Key: machineKey(machine),
        UpdateExpression: 'SET ' + parts.join(', '), ConditionExpression: 'attribute_exists(machineId)',
        ExpressionAttributeNames: names, ExpressionAttributeValues: values,
      });
    },

    /** Clears the staff override and bumps reportVersion so the reporting API recomputes status. */
    markMachineFixed(machine, at) {
      return update({
        TableName: tables.machines, Key: machineKey(machine),
        UpdateExpression: 'SET staffStatus = :null, staffNote = :null, staffUpdatedAt = :at ADD reportVersion :one',
        ConditionExpression: 'attribute_exists(machineId)',
        ExpressionAttributeValues: { ':null': null, ':at': at, ':one': 1 },
      });
    },

    /** Moderation: hide a report from students and from status (same undoneAt Grace's API ignores). */
    removeReport(report, at, reason, by) {
      return update({
        TableName: tables.reports, Key: reportKey(report),
        UpdateExpression: 'SET undoneAt = :at, resolvedBy = :staff, adminStatus = :removed, removedReason = :reason, removedAt = :at, removedBy = :by REMOVE fixedAt',
        ConditionExpression: 'attribute_exists(reportKey) AND attribute_not_exists(undoneAt)',
        ExpressionAttributeValues: { ':at': at, ':staff': 'staff', ':removed': 'removed', ':reason': reason, ':by': by },
      });
    },

    /** Undo a removal; only reports staff removed can be restored. */
    restoreReport(report) {
      return update({
        TableName: tables.reports, Key: reportKey(report),
        UpdateExpression: 'SET adminStatus = :new REMOVE undoneAt, resolvedBy, removedReason, removedAt, removedBy',
        ConditionExpression: 'attribute_exists(reportKey) AND adminStatus = :removed',
        ExpressionAttributeValues: { ':new': 'new', ':removed': 'removed' },
      });
    },

    /** Makes the reporting API recompute a machine's status after its reports changed. */
    bumpReportVersion(machine) {
      return update({
        TableName: tables.machines, Key: machineKey(machine),
        UpdateExpression: 'ADD reportVersion :one', ConditionExpression: 'attribute_exists(machineId)',
        ExpressionAttributeValues: { ':one': 1 },
      });
    },

    /** App-wide staff settings (one item in the rate-limit table, no TTL). */
    async getSettings() {
      return (await db.send(new GetCommand({ TableName: tables.settings, Key: { bucketKey: SETTINGS_KEY } }))).Item ?? null;
    },
    async putSettings(settings, by, at) {
      await db.send(new PutCommand({ TableName: tables.settings, Item: { bucketKey: SETTINGS_KEY, ...settings, updatedBy: by, updatedAt: at } }));
    },

    /** New room; false if one with that id already exists. */
    async putRoom(item) {
      try {
        await db.send(new PutCommand({ TableName: tables.rooms, Item: item, ConditionExpression: 'attribute_not_exists(roomId)' }));
        return true;
      } catch (error) {
        if (conditionFailed(error)) return false;
        throw error;
      }
    },

    async putMachine(item) {
      try {
        await db.send(new PutCommand({ TableName: tables.machines, Item: item, ConditionExpression: 'attribute_not_exists(machineId)' }));
        return true;
      } catch (error) {
        if (conditionFailed(error)) return false;
        throw error;
      }
    },

    listReportsSince(since) {
      return all(db, ScanCommand, {
        TableName: tables.reports, FilterExpression: 'createdAt >= :since',
        ExpressionAttributeValues: { ':since': since },
      });
    },

    /** ByReportId projects ALL attributes, so the index item is enough to address the base item. */
    async findReport(id) {
      const result = await db.send(new QueryCommand({
        TableName: tables.reports, IndexName: 'ByReportId', KeyConditionExpression: 'reportId = :id',
        ExpressionAttributeValues: { ':id': id }, Limit: 1,
      }));
      return result.Items?.[0] ?? null;
    },

    /** Fixed keeps the first time it was marked fixed; any other status clears it. */
    setReportAdminStatus(report, status, at) {
      return update({
        TableName: tables.reports, Key: reportKey(report),
        UpdateExpression: status === 'fixed' ? 'SET adminStatus = :status, fixedAt = if_not_exists(fixedAt, :at)' : 'SET adminStatus = :status REMOVE fixedAt',
        ConditionExpression: 'attribute_exists(reportKey)',
        ExpressionAttributeValues: status === 'fixed' ? { ':status': status, ':at': at } : { ':status': status },
      });
    },

    listMachineReports(machineId) {
      return all(db, QueryCommand, {
        TableName: tables.reports, KeyConditionExpression: 'machineId = :id',
        ExpressionAttributeValues: { ':id': machineId }, ConsistentRead: true,
      });
    },

    /** Returns false when the report was already undone (for example by the student) in the meantime. */
    async resolveReport(report, at) {
      return Boolean(await update({
        TableName: tables.reports, Key: reportKey(report),
        UpdateExpression: 'SET undoneAt = :at, resolvedBy = :staff, adminStatus = :fixed, fixedAt = if_not_exists(fixedAt, :at)',
        ConditionExpression: 'attribute_exists(reportKey) AND attribute_not_exists(undoneAt)',
        ExpressionAttributeValues: { ':at': at, ':staff': 'staff', ':fixed': 'fixed' },
      }));
    },
  };
}
