# Snapshot Testing

This document describes the snapshot testing strategy for CosmosVote frontend components.

## Overview

Snapshot tests capture the rendered output of a component and store it as a reference. On subsequent test runs, the output is compared to the stored snapshot. If they differ, the test fails, alerting developers to unintended UI changes.

## Benefits

- **Regression detection**: Catch unintended UI changes
- **Documentation**: Snapshots serve as living documentation of component output
- **Confidence**: Ensure components render consistently across changes
- **Fast feedback**: Quick validation without manual visual inspection

## Coverage

The following components have snapshot test coverage:

| Component | Test File | Status |
|-----------|-----------|--------|
| `Header` | `__snapshots__/Header.snap.test.tsx` | ✅ Complete |
| `ProposalCard` | `test/ProposalCard.snapshot.test.tsx` | ✅ Complete |
| `ProposalDetail` | `ProposalDetail.test.tsx` | ✅ Complete |
| `DelegationPanel` | `__snapshots__/DelegationPanel.snap.test.tsx` | ✅ Complete |
| `UserDashboard` | `__snapshots__/UserDashboard.snap.test.tsx` | ✅ Complete |
| `CreateProposalForm` | `__snapshots__/CreateProposalForm.snap.test.tsx` | ✅ Complete |
| `FaucetPage` | `FaucetPage.test.tsx` | ✅ Complete |

### Error Message Snapshots

User-facing error messages are pinned by snapshot tests so that any change to the exact
message text is caught. Error-message snapshots are added to the existing component test
files (not separate files) and cover every error rendering path:

| Component | Error paths covered |
|-----------|---------------------|
| `ProposalDetail` | Vote submission errors (insufficient funds, rejected/denied signature, RPC failure), proposal load failure |
| `CreateProposalForm` | Required-field validation, title/description length validation, deposit validation, submission RPC failure |
| `DelegationPanel` | Delegation/undelegation RPC failures, invalid amount validation, wallet not connected |
| `FaucetPage` | Faucet request RPC failure, rate-limit/cooldown errors, invalid address validation |

When an error-message snapshot fails, the diff shows both the previously stored message text
and the newly rendered message text, so reviewers can confirm the wording change was intentional.

## Running Snapshot Tests

### Run all tests
\`\`\`bash
cd frontend
npm run test
\`\`\`

### Run snapshot tests only
\`\`\`bash
npm run test -- --grep "snapshots?"
\`\`\`

### Update snapshots (after intentional UI changes)
\`\`\`bash
npm run test -- -u
# or
npm run test -- --update
\`\`\`

> **Update snapshots deliberately, never blindly.** Do not run `-u` as a reflex to make a
> failing test pass. First run the tests without `-u`, read the failure diff — it contains both
> the old and the new message text — and confirm the change is intentional. Only then update the
> snapshots and commit the `.snap` changes alongside the code change that caused them.

### Run specific component snapshot tests
\`\`\`bash
npm run test -- Header.snap.test.tsx
npm run test -- UserDashboard.snap.test.tsx
\`\`\`

## When to Update Snapshots

✅ **Safe to update:**
- Intentional UI/style changes
- New props or features added
- Refactoring that changes HTML structure
- Dependency updates that affect rendering

❌ **Review carefully:**
- Unexpected snapshot failures may indicate bugs
- Always review the diff before updating
- Consider if the change was intentional
- **Error-message snapshots especially**: a failing error snapshot means user-facing wording
  changed. Inspect the diff (old vs. new message text) and confirm the new wording is correct
  before updating — never run `-u` without reading the diff first.

## Snapshot Best Practices

### 1. Keep snapshots small and focused
Test one component state per snapshot:
\`\`\`typescript
it('matches snapshot when connected', () => {
  const { container } = render(<Header {...props} walletAddress="G..." />);
  expect(container).toMatchSnapshot();
});

it('matches snapshot when disconnected', () => {
  const { container } = render(<Header {...props} walletAddress={null} />);
  expect(container).toMatchSnapshot();
});
\`\`\`

### 2. Use meaningful test names
Test names should describe the component state:
- ✅ `"matches snapshot when connected with balance"`
- ❌ `"snapshot test 1"`

### 3. Mock dependencies
Use `vi.mock()` to isolate components:
\`\`\`typescript
vi.mock('../api', () => ({
  fetchDelegation: vi.fn(() => Promise.resolve(null)),
}));
\`\`\`

### 4. Test different states
Cover key variations:
- Loading states
- Error states
- Empty states
- Fully populated states
- Edge cases (very long text, etc.)

### 5. Review snapshot diffs
Before updating, always run:
\`\`\`bash
git diff frontend/src/components/__snapshots__/
\`\`\`

## Snapshot Storage

Snapshots are stored in `__snapshots__/` directories next to test files:

\`\`\`
frontend/src/components/
├── Header.tsx
├── Header.test.tsx
├── __snapshots__/
│   ├── Header.snap.test.tsx
│   └── Header.snap.test.tsx.snap    # Generated by vitest
├── UserDashboard.tsx
└── __snapshots__/
    ├── UserDashboard.snap.test.tsx
    └── UserDashboard.snap.test.tsx.snap
\`\`\`

**Important**: Snapshot files (`.snap`) must be committed to git!

## CI Integration

Snapshot tests run automatically in CI:
- PR builds fail if snapshots don't match
- Forces developers to review and commit updated snapshots
- Prevents unintended UI regressions from merging

See `.github/workflows/ci.yml` for the CI configuration.

## Troubleshooting

### Snapshots fail on CI but pass locally
- Ensure you've committed the `.snap` files
- Check for platform-specific differences (line endings, etc.)
- Run `npm run test -- -u` and commit the updated snapshots

### "Cannot find module" errors
- Verify all imports in test files are correct
- Check that mocked modules match actual module exports
- Run `npm install` to ensure dependencies are installed

### Large snapshot diffs
- Consider breaking the test into smaller, more focused tests
- Check if the component is too complex and should be split
- Use `toMatchInlineSnapshot()` for small, critical snapshots

## Related

- Issue #104: Add snapshot tests for all frontend components
- Issue #550: Add snapshot tests for all error messages shown to users
- `docs/frontend-testing.md` - General frontend testing guidelines
- [Vitest Snapshot Testing](https://vitest.dev/guide/snapshot.html) - Official docs
- `.github/workflows/ci.yml` - CI configuration

## Future Enhancements

- [ ] Add visual regression testing with Playwright
- [ ] Implement snapshot size budgets
- [ ] Add snapshot coverage metrics to CI
- [ ] Create snapshot diff viewer for PRs
