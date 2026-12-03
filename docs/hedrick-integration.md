# Hedrick Summit: map + shared reports + AI + personal timers

Updated December 2, 2026. This replaces the earlier split between a local map demo
and the four-machine Demo Hall integration room.

- Main room: https://d155jtb0j4oz9c.cloudfront.net/hedrick-summit?solo
- Example washer: https://d155jtb0j4oz9c.cloudfront.net/m/hs-12?solo
- API room ID: `hedrick-summit`; machine codes: `hs-1` through `hs-44`.
- The map's existing arrangement is retained: 20 washers, 24 dryers.

## What is connected

Every map machine now comes from the same AWS reporting API used by Demo Hall.
Reports accept multiple problems or one successful setting, persist on AWS, and
are visible to other browsers. Owner-only Undo survives reload. Clothes tips call
Amazon Bedrock for the selected Hedrick machine. Personal timers support a chosen
duration and survive immediate reload, but remain private to that browser.

In normal mode, the map displays API conditions and new machines start unknown.
The **Demo** button restores the original colored inventory conditions for demo
day and displays the inventory notice. This is a presentation overlay: API IDs,
shared reports and real AI requests remain unchanged. Switching Demo off reveals
the latest API conditions, including changes received while demo mode was on.
No sample reports, statistics or machine statuses are written to AWS. The legend and room totals distinguish reported condition
from free/in-use availability. Live WASH availability still needs a verified room
code and machine mapping.

The restored toggle works with the current staff-managed floor plan and Your load
card. Sample colors never change staff edits or report data. Machine detail shows
the actual **Shared status** below its demo notice, and timer eligibility continues
to use that actual state. The toggle is saved in this browser and applies to both
map and grid views. It is available on Hedrick's regular page as well as `/demo`.

The layout and inventory remain explicitly demo/unverified data. Do not present
these as verified UCLA equipment or a live WASH feed. Repair-form actions remain
blocked for this unverified inventory.

Hedrick is first in the room picker and is selected for former local-map or Demo
Hall defaults. Demo Hall remains a secondary integration room, with its existing
reports untouched. Old `map-demo-hedrick-summit` and `map-demo-hs-*` links resolve
to the connected room/machine. Old local sample reports are not uploaded as real
student reports. Existing scoped personal timers are remapped to matching `hs-*`
machines.

## Repeatable data setup

```sh
# Read-only preflight
uv run --with boto3 --with 'botocore[crt]' infra/seed_hedrick.py
# Add missing inventory
uv run --with boto3 --with 'botocore[crt]' infra/seed_hedrick.py --apply
```

The seed verifies selected Region, project identity and reporting-stack table
names. It checks for conflicting machine codes before writing and conditionally
inserts only missing items. It does not edit/delete existing reports or reset
report-derived machine state. A repeated run reports 44 existing and zero to add.
Backend deployments through infra/reporting.py also run this additive seed.
No new AWS services or tables were required.

The timer save path now persists start, extension, cancellation and completion
immediately rather than waiting for the normal render debounce. This prevents a
fast refresh from dropping a new timer.

## Verification

- 35 frontend tests, including live Hedrick inventory, report submission, layout
  metadata, legacy links, immediate timer persistence and the earlier regressions.
- 14 infrastructure tests, including seed conflict rejection, read-only default,
  selected-Region protection and preserving existing machine state on repeat runs.
- Browser: open Washer 12 from the 44-machine map; submit two problems; read the
  report with an independent client; reload and owner-undo it.
- Browser: actual Bedrock response for hs-12; start a 12-minute timer, immediately
  reload, reopen it at 11:58, and cancel successfully.
- Seed verified live: 44 unknown-condition records, no reports inserted; rerun
  confirms no overwrite. Synthetic shared test reports were undone.
