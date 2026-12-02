# data/ (Member B)

Mock/seed data as JSON: laundry rooms, machines (with short codes for QR stickers, and labels matching the physical machine numbers), and a few sample reports.
Member A uses it as mock data before the API is live, and the seed script loads it into DynamoDB.

`machine-observations.json` records user-confirmed physical labels separately from
the demo seed. These observations are not automatically loaded into DynamoDB.
Resolve numbering/type conflicts and obtain the room location code before mapping
them to API machine codes or WASH availability identifiers.
