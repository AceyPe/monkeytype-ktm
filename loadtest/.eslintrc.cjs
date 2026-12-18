/**
 * The load tests are k6 scripts: ES modules run by k6, not Node, so they get
 * their own config instead of falling back to ESLint's script-mode defaults.
 * @type {import("eslint").Linter.Config}
 */
module.exports = {
  root: true,
  extends: ["eslint:recommended"],
  parserOptions: {
    sourceType: "module",
    ecmaVersion: 2022,
  },
  env: {
    es2022: true,
  },
  globals: {
    // provided by the k6 runtime
    __ENV: "readonly",
    __VU: "readonly",
    __ITER: "readonly",
    open: "readonly",
    console: "readonly",
  },
  overrides: [
    {
      // helper scripts in here run under Node
      files: ["*.cjs"],
      parserOptions: { sourceType: "script" },
      env: { node: true },
    },
  ],
};
