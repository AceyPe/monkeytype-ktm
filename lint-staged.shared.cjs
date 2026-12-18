const { ESLint } = require("eslint");

/** Shell-quotes a path for a lint-staged command. */
const quote = (file) => `"${file.replace(/"/g, '\\"')}"`;

/**
 * ESLint 8 warns "File ignored because of a matching ignore pattern" for every
 * ignored file passed to it explicitly (e.g. __tests__/), so drop those first.
 */
async function eslintCommand(files, cwd) {
  const eslint = new ESLint({ cwd });
  const ignored = await Promise.all(
    files.map(async (file) => eslint.isPathIgnored(file)),
  );
  const lintable = files.filter((_, index) => !ignored[index]);
  return lintable.length > 0 ? [`eslint ${lintable.map(quote).join(" ")}`] : [];
}

/**
 * lint-staged config shared by the root and the frontend package. Lives
 * outside lint-staged.config.cjs because lint-staged treats every exported
 * key of a config file as a file pattern.
 */
function createConfig(cwd) {
  return {
    "*.{json,scss,css,html}": "prettier --write",
    "*.{ts,js}": async (files) => {
      const all = files.map(quote).join(" ");
      return [
        `prettier --write ${all}`,
        `oxlint ${all}`,
        ...(await eslintCommand(files, cwd)),
      ];
    },
  };
}

module.exports = { createConfig };
