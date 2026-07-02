describe('test harness', () => {
  it('runs TypeScript tests', () => {
    expect(1 + 1).toBe(2);
  });

  it('resolves the @/ path alias', () => {
    // The alias maps to src/; theme constants ship with the scaffold.
    const theme = require('@/constants/theme');
    expect(theme).toBeDefined();
  });
});
