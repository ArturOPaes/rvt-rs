# Duplex Apartment provenance verification, 2026-08-18

This document records the provenance check that had to pass before any Duplex
count could be written into `tests/fixtures/project-counts/duplex.json`. It is
written for someone who did not watch the run: every claim names the artefact it
came from, and every hypothesis that was knocked down is recorded, because a
knocked-down hypothesis saves the next person the same day of work.

No Autodesk software was installed, run, or decompiled. Every statement below
comes from reading published files. See [`CLEANROOM.md`](../CLEANROOM.md).

## Artefacts, with digests

| Artefact | Source | SHA256 | Bytes |
|---|---|---|---|
| `Duplex.rvt` | `MadsHolten/BOT-Duplex-house`, path `Model files/Revit/Duplex.rvt` | `b5ed9f13daffabe32c8b87e66eb36d43495f104553054c79e3161fc985337f62` | 10 391 552 |
| `Duplex_A_20110907.ifc` | `buildingsmart-community/Community-Sample-Test-Files`, path `IFC 2.3.0.1 (IFC 2x3)/Duplex Apartment/Duplex_A_20110907.ifc` | `b347a2c8aa8fff6db896a4417a9c50c22ac0ccd7c5cfc22b99b8d29336c606ed` | 2 380 763 |
| `Duplex.ifc` | `MadsHolten/BOT-Duplex-house`, path `Model files/IFC/Duplex.ifc` | `b347a2c8aa8fff6db896a4417a9c50c22ac0ccd7c5cfc22b99b8d29336c606ed` | 2 380 763 |
| `2012-03-23-Duplex-Design.xlsx` | `buildingsmart-community/Community-Sample-Test-Files`, same directory | `ff7dde2cf3c71da2f7854ca8e21b5b73c513b2acc219d5eaf19aeaba8423bf9e` | 197 832 |
| `2012-03-23-Duplex-Handover.xlsx` | same directory | `26cdaf0bbf34b67f0f68c78de5bc3c1c3a285df97223c2704c9175b1936fdd4a` | 233 186 |

## Hypothesis 1 — the two repositories ship the same IFC file

**Confirmed, and upgraded from indirect evidence to proof.** The earlier research
recorded only that the two files had the same byte size, which is an indication
and not a proof. The buildingSMART copy is stored under Git LFS, and the LFS
pointer file itself declares the content digest of the tracked object:

```
version https://git-lfs.github.com/spec/v1
oid sha256:b347a2c8aa8fff6db896a4417a9c50c22ac0ccd7c5cfc22b99b8d29336c606ed
size 2380763
```

That digest is exactly the SHA256 of the file downloaded from the BOT
repository. The two files are byte-identical.

The consequence matters and cuts against the convenient reading: Mads Holten did
not export a fresh IFC from his Revit file. He redistributed buildingSMART's 2011
export unchanged. So the presence of an IFC next to the Revit file in that
repository is the author's assertion that they are the same model, not
independent evidence produced from the Revit file.

## Hypothesis 2 — the COBie workbook describes the model in `Duplex_A_20110907.ifc`

**Confirmed for the architectural rows, by GlobalId identity.** Every COBie sheet
carries an `ExtIdentifier` column holding the IFC GlobalId of the object the row
was extracted from. Extracting the 3 896 GlobalIds present in the reference IFC
and testing each sheet's identifiers against that set:

| COBie sheet | Data rows | Rows with a GlobalId | Resolve in the architectural IFC | Do not resolve |
|---|---|---|---|---|
| Facility | 1 | project/site/building triple | 3 of 3 | 0 |
| Floor | 4 | 4 | 4 | 0 |
| Space | 22 | 21 | 21 | 0 |
| Zone | 20 | 0 | — | — |
| Type | 43 | 43 | 20 | 23 |
| Component | 232 | 232 | 99 | 133 |
| System | 36 | 0 | — | — |
| Coordinate | 42 | 42 (21 distinct) | 0 | 21 |

Not one architectural identifier fails to resolve. A count oracle that shares
GlobalIds with a model is describing that model.

## Hypothesis 3 — the COBie category counts are counts of this model's elements

**Knocked down, and this is the most important negative result here.** The
workbook is a *federated* extract covering the architectural, MEP, electrical,
and plumbing discipline models at once. Its `ExternalSystem` column says so
directly:

- `Component`, 232 rows: 99 authored by `Autodesk Revit Architecture 2011`, 133
  by `Autodesk Revit MEP 2011`. The 133 MEP identifiers resolve to nothing in the
  architectural IFC.
- `Type`, 43 rows: 20 architectural, 23 MEP.
- `Zone`, 20 rows, and `System`, 36 rows: every row has `ExternalObject`
  `IfcPropertySingleValue` and no `ExtIdentifier`, and the architectural IFC
  contains zero `IfcZone` instances. These are property-derived groupings, not
  elements.
- `Space`, 22 rows: the twenty-second row is named `Site`, described as
  `Outside of building`, has no `ExternalSystem` and no identifier, and
  corresponds to no `IfcSpace`. The model has **21** spaces.
- `System` rows carry `ExternalSystem` values ranging from
  `Autodesk Revit MEP 2011` to `Autodesk Revit MEP 2018`, so the workbook was
  edited well after the 2011 extraction.

So the headline figures from the earlier research — Space 22, Zone 20, Type 43,
Component 232, System 36 — must not be written into a manifest as element counts
for this Revit file. Taken literally they would have asserted 22 spaces where
there are 21, 20 zones where there are none, and 232 components against a file
that contains 99 of them.

Where the COBie rows *do* reduce to an element population, the reconciliation is
exact and is recorded in the manifest:

| COBie `ExternalObject` | Architectural rows | Reference IFC population | Match |
|---|---|---|---|
| `IfcDoor` | 14 | `IFCDOOR` 14 | yes |
| `IfcWindow` | 24 | `IFCWINDOW` 24 | yes |
| `IfcFurnishingElement` | 61 | `IFCFURNISHINGELEMENT` 61 | yes |
| `IfcBuildingStorey` (Floor sheet) | 4 | `IFCBUILDINGSTOREY` 4 | yes |
| `IfcSpace` (Space sheet) | 21 | `IFCSPACE` 21 | yes |

The 20 architectural `Type` rows are a curated managed-asset subset of the
reference IFC's 6 `IfcDoorStyle`, 6 `IfcWindowStyle`, and 25 `IfcFurnitureType`
definitions, so no COBie row count equals any IFC type population. That row is
recorded as `unknown` with the reason spelled out, not massaged into a number.

Walls, slabs, roofs, beams, and materials are not scheduled by COBie at all. For
those categories the only independent source is the 2011 Autodesk export itself,
and the manifest says so on each row rather than implying a second witness.

## Hypothesis 4 — `Duplex.rvt` is the architectural model that produced the reference IFC

**Corroborated, not proven, and it is demonstrably not the 2011 file.**
`rvt-info` on the file reports:

```
version:       2018
build:         20170927_1515(x64)
original path: U:\Erhvervs-Ph.d\Test-modeller\Duplex\Duplex_A.rvt
```

The committed Revit file is a **Revit 2018 re-save** of `Duplex_A.rvt`, made
during the BOT-Duplex-house research project, not the Revit 2011 file that
Autodesk exported `Duplex_A_20110907.ifc` from. Its own history stream carries
two entries, both Revit 2018.

To test discipline membership without decoding anything, the decompressed
streams were searched for the exact strings the COBie workbook names, in both
ASCII and UTF-16LE:

| String set | Found in `Duplex.rvt` streams |
|---|---|
| 22 COBie space names (`A101` … `R301`, `Site`) | 22 of 22 |
| 4 COBie floor names (`Level 1`, `Level 2`, `Roof`, `T/FDN`) | 4 of 4 |
| 14 architectural component family names (`M_Single-Flush`, `M_Casement`, `M_Sofa`, …) | 14 of 14 |
| 22 MEP component family names (`M_Hot Water Boiler - 59-440 kW`, `M_Bath Tub`, `M_Range`, …) | **0 of 22** |

The file is the architectural discipline model and nothing else. That is why the
manifest's `mep` row is a `known` zero rather than an unknown: a decoder that
ever reports an `IfcFlowTerminal` out of this file has hallucinated it.

What is *not* proven is that the 2018 re-save has the same element population as
the 2011 file. String presence is not a count, and nobody has recounted the 2018
file from an independent source. The manifest states this limit explicitly in
`source.notes`: the counts describe the 2011 architectural model and are carried
over to the 2018 re-save by inheritance, not by measurement. If a decoder later
recovers, say, 55 walls instead of 56, that is a finding to investigate against
the re-save, not automatically a decoder bug.

## Hypothesis 5 — our reader can open a 2018 file

**Confirmed for the container, empty for the elements.** `rvt-info` reads the
CFB container, all 16 streams (10 343 309 bytes), the version and build strings,
and infers 7 840 class names from `Formats/Latest`. `rvt-ifc` runs to completion
and writes a valid but empty scaffold:

```
"decoded":  { "production_walker_elements": 0, "arcwall_records": 0, "class_counts": {} }
"exported": { "building_elements": 0, "storey_count": 0, "material_count": 0,
              "unit_assignment_count": 0 }
"confidence": { "level": "scaffold", "score": 0.25 }
```

This is the expected result, not a regression: layer 4, the partition-stream wire
format, is still unsolved, and the production walker is validated on 2024–2026
while this file is 2018. The file is usable as a fixture today precisely because
every count is a `known_gap` with a decoder expectation of zero, and the harness
will fail the moment the decoder starts emitting elements without the manifest
being updated to match.

The relevant `rvt-doc` note is worth repeating verbatim: *"Walker currently
validated on Revit 2024–2026. Values for this release are experimental."*

## Licence and attribution

The BOT-Duplex-house repository carries no licence file. The provenance of the
data is buildingSMART's, and its README states the terms:

> Creative Commons (CC BY 4.0). … you must identify the source of the information
> as "BSI (2020) 'Duplex Apartment Test Files,' buildingSMART International" and
> add this GitHub URL, and … if you make changes to these files you must indicate
> the types of changes made.

Consequences recorded in the manifest and to be honoured by anything that mirrors
these files:

1. Attribution string is fixed: `BSI (2020) "Duplex Apartment Test Files,"
   buildingSMART International`, plus the
   `buildingsmart-community/Community-Sample-Test-Files` URL.
2. The Revit file is a *changed* derivative — a Revit 2018 re-save of the 2011
   `Duplex_A.rvt` — and CC BY 4.0 requires that change to be stated wherever the
   file is redistributed. It is stated in `source.notes` of the manifest and here.
3. CC BY 4.0 is compatible with this repository's Apache-2.0 licensing for test
   data: it is data under a permissive attribution licence, not linked code.
4. Nothing is committed to this repository. Only the manifest, the digests, and
   this record are. The fixtures are fetched into the local corpus directory
   named by `RVT_PROJECT_CORPUS_DIR`.

## Verdict

The Duplex enters the corpus as a **primary fixture**, with the two limits above
carried in the manifest rather than filed off:

- the counts are the 2011 architectural model's, inherited by the 2018 re-save
  without an independent recount;
- the COBie workbook corroborates five categories exactly and is explicitly not
  a count source for the rest.

## Reproducing this check

```bash
mkdir -p corpus && cd corpus
curl -sL -o Duplex.rvt \
  "https://raw.githubusercontent.com/MadsHolten/BOT-Duplex-house/master/Model%20files/Revit/Duplex.rvt"
curl -sL -o Duplex_A_20110907.ifc \
  "https://media.githubusercontent.com/media/buildingsmart-community/Community-Sample-Test-Files/main/IFC%202.3.0.1%20(IFC%202x3)/Duplex%20Apartment/Duplex_A_20110907.ifc"
curl -sL -o 2012-03-23-Duplex-Design.xlsx \
  "https://raw.githubusercontent.com/buildingsmart-community/Community-Sample-Test-Files/main/IFC%202.3.0.1%20(IFC%202x3)/Duplex%20Apartment/2012-03-23-Duplex-Design.xlsx"
shasum -a 256 *
cd ..

cargo run --bin rvt-info -- corpus/Duplex.rvt
cargo run --bin rvt-ifc -- corpus/Duplex.rvt -o /tmp/duplex.ifc --diagnostics /tmp/duplex.json
RVT_PROJECT_CORPUS_DIR=corpus cargo test --test project_count_fixtures
```

The harness was negative-controlled: perturbing the manifest's `windows`
expectation from 24 to 25 makes
`project_count_manifests_match_available_corpus` fail with
`bsi-duplex-apartment-architectural.windows source IFCWINDOW: actual 24,
expected 25 +/- 0`, which is how we know the reference-IFC assertions actually
execute rather than being skipped.
