# Project Count Fixtures

These manifests record count targets for curated real project files. They are
used by `tests/project_count_fixtures.rs`.

Count statuses are intentionally explicit:

- `known` means the count comes from a redistributable source such as a paired
  Revit IFC export or an owner-supplied schedule.
- `known_gap` means the source count is known, but the current decoder is
  expected to miss it. The manifest must name the tracking issue and, when
  applicable, the unsupported feature surfaced by export diagnostics.
- `decoder_baseline` means the count is not an authoritative model count; it
  pins current decoder output so regressions are visible until an authoritative
  schedule or reference export is available.
- `unknown` means no authoritative count is available yet. The manifest must
  include a reason, so missing data is deliberate and reviewable.

Do not mark a category as `known` unless the source is recorded in the manifest.

A manifest must cover every category in `REQUIRED_CATEGORIES` (see
`tests/project_count_fixtures.rs`) and may add more; extra categories are
checked by the same rules. Use an extra category rather than bending a required
one when the model draws a distinction the required list does not, for example
`walls_non_standard_case` for the plain `IfcWall` instances alongside the
`IfcWallStandardCase` population counted as `walls`.

## Available fixtures

| Manifest | Model | Independent count source |
|---|---|---|
| `2024-core-interior.json` | `2024_Core_Interior.rvt`, Revit 2024, MIT | Paired Revit IFC export, mostly zeros |
| `revit-ifc5-einhoven.json` | `Revit_IFC5_Einhoven.rvt`, Revit 2023, MIT | None; wall row pins decoder output only |
| `duplex.json` | `Duplex.rvt`, buildingSMART Duplex Apartment architectural model, CC BY 4.0 | 2011 Autodesk IFC2X3 export plus the COBie Design workbook |

`duplex.json` is the only manifest with a non-trivial third-party count oracle.
Read [`docs/duplex-provenance-2026-08-18.md`](../../../docs/duplex-provenance-2026-08-18.md)
before changing any of its rows: two of its provenance limits — the committed
Revit file is a 2018 re-save of the 2011 model, and the COBie workbook is a
federated multi-discipline extract — are the reason several plausible-looking
COBie figures are deliberately *not* recorded as counts.

The corpus files themselves are never committed. Fetch them into the directory
named by `RVT_PROJECT_CORPUS_DIR`; manifests whose project file is absent are
skipped with a message rather than failing.
