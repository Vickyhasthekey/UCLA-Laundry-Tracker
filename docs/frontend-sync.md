# Selective frontend integration — December 2, 2026

Historical import record. The later [Hedrick integration](hedrick-integration.md)
connects the map to AWS reports and AI; the local-only map described below has
been replaced. The regression protections remain.

Source reviewed: `frontend` at `0d1eff2d36e9b14bee9f5a7e70751e13b533c1f2`.
Changes are on `Vicky`; no merge into main or changes to the teammate branch.

## Imported

- Westwood Sky / Bruin Night themes, Helvetica styling, and Auto/Day/Night
  controls in the header and Account. Auto follows the device color scheme;
  explicit selection survives reload.
- Hedrick Summit's 44-machine static floor-map demonstration beside the API room.
  Its room ID is `map-demo-hedrick-summit`; machine codes start `map-demo-hs-`.
  Namespaced IDs keep the sample inventory separate from backend inventory.
- WASH repair-form helper: opens the official form and copies details for the
  student to review and paste. It never submits a request automatically.
  The popup opens synchronously before clipboard permission is awaited, and
  manual-copy details remain visible when clipboard access fails.

Map demo reports are local, support multiple selections and owner undo, and
never call the reporting API. Both map machines and the `r-demo` reporting test
inventory are blocked from preparing real repair requests. A generic form link
remains available for someone with verified physical-machine details.

## Preserved and regression checked

| Reviewed issue | Behavior on Vicky |
| --- | --- |
| Same on a worked-fine report creates a false problem | No Same control for live reports; successful sample reports cannot trigger Same either. No POST occurs. |
| Working condition becomes Free availability | API works maps to Reported working. WASH availability remains separate; no inferred free count. |
| Timer cancellation/completion clears caution | Live timers preserve health; sample timers restore their previous condition rather than blindly setting free. |
| Detail refresh updates a replaced machine object | The awaited detail response is applied to the current object in the store. |
| Success-only reports fabricate 100% setting statistics | Reporting adapter leaves unsupported setting statistics empty. Sample map statistics remain explicitly demo data. |
| Undo disappears after the toast/reload | Ownership is persisted per API URL and Undo remains in Recent reports. Server ownership enforcement is retained. |

The multi-select problem form, single-setting successful reports, browser-local
personal timers, Bedrock suggestions, WASH availability adapter, structured
errors and connection/retry guard remain in place. Backend code and routes are
unchanged by this integration. Live availability still needs a verified room
code and physical-machine mapping.

## Validation

- Frontend: 28 tests pass, including regressions for all six reviewed issues and
  demo/API boundaries. TypeScript/Vite build and lint pass.
- Existing 22 live reporting checks pass against the deployed frontend.
- Browser: both themes, persistent selection, Auto light/dark switching, static
  map with 44 machines, local demo reporting/undo after reload, and blocked demo
  repair action verified.
- Hosted browser: two selected issues saved together, retained after reload,
  and owner-undone. No Same action is offered on live reports.
- Hosted personal timer starts, survives reload, and cancels. Bedrock suggestions
  still return through the live API with the night theme.
- Mobile checks at 390 by 844 show no horizontal overflow. No real repair
  requests were submitted; synthetic shared reports were undone after testing.

Frontend: https://d155jtb0j4oz9c.cloudfront.net
Map demo: https://d155jtb0j4oz9c.cloudfront.net/map-demo-hedrick-summit?solo
