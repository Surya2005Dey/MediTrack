# MediTrack design

Goal: a counter tool that is calm and quick to read. The most urgent thing on a
screen should be the most visible thing on it. Features and wording of actions do
not change.

## Look

- Deep teal sidebar, soft grey-green page, white cards with a light shadow.
- Teal is for actions. Red, amber and green only mean status.
- Geist type. Numbers that are compared use `tabular-nums`, money and quantity
  columns align right.
- Rounded corners: cards `rounded-2xl`, controls `rounded-lg`.
- Light theme only.

## Shared pieces (`src/app/globals.css`, `src/components`)

| Need | Use |
|---|---|
| Page title | `PageHeader` |
| Heading inside a page | `SectionHeader` |
| Headline number | `Stat` (with `icon`) |
| Nothing to show | `EmptyState` (with `icon`) |
| Box | `.card`, `.card-title` |
| Buttons | `.btn`, `.btn-secondary`, `.btn-danger`, `.btn-ghost`, plus `.btn-lg` |
| Form | `Field`, `.label`, `.input` |
| Table | `.table-wrap` > `table.table`; `.num` on number cells |
| Status | `.badge-red`, `.badge-amber`, `.badge-green`, `.badge-gray` |
| Message | `.notice` with `.notice-error`, `-success`, `-warn` or `-info` |
| Text link | `.link` |

## Rules

- Works at 375px wide with no sideways scrolling of the page. Wide tables scroll
  inside `.table-wrap`.
- Every control has a visible focus ring and a label. Colour is never the only
  sign of a status.
- Staff screens show no cost, profit or money at risk.
- Printing a bill shows the bill only.
