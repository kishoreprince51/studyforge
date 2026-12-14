# Course.xyz Reference Audit

## Scope
Searched all tracked repository files (excluding node_modules, .git, .next, release) for:
Course.xyz, course.xyz, coursexyz, Course XYZ, Courseit, CourseIt, courseit, and competitor branding.

## Method
`git ls-files` enumerated tracked files; each was scanned case-insensitively.

## Findings (before cleanup)
Competitor references existed in:
- components/views/AboutView.tsx (user-facing UI: "not affiliated with CourseIt")
- REVERSE_ENGINEERING_REPORT.md
- TECHNOLOGY_STACK_REPORT.md
- UI_UX_ANALYSIS.md
- USER_WORKFLOW_REPORT.md
- TRANSCRIPT_AND_SEGMENTATION_REPORT.md
- FEATURE_INVENTORY.md
- courseit-architecture-report.md
- API_AND_INTEGRATION_REPORT.md
- TEST_REPORT.md
- docs/NAME_CLEARANCE.md

## Actions taken
- Removed competitor name from AboutView.tsx.
- Deleted competitor research reports.
- Archived QA reports and redacted remaining competitor names in archived docs.
- Moved NAME_CLEARANCE.md to docs/research/ and redacted competitor names.

## Result (after cleanup)
No tracked file contains Course.xyz or competitor branding references.
Verified by re-scan: 0 matches.
