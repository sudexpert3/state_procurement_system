import boundaries from "eslint-plugin-boundaries";

export const eslintBoundariesConfig = {
  plugins: {
    boundaries,
  },
  settings: {
    "import/resolver": {
      typescript: {
        alwaysTryTypes: true,
      },
    },

    "boundaries/elements": [
      {
        type: "app",
        pattern: "./src/app",
      },
      {
        type: "features",
        pattern: "./src/features/*",
      },
      {
        type: "services",
        pattern: "./src/services/*",
      },
      {
        type: "shared",
        pattern: "./src/shared",
      },
    ],
  },
  rules: {
    "boundaries/dependencies": [
      2,
      {
        default: "allow",
        rules: [
          {
            from: { type: "shared" },
            disallow: { to: { type: ["app", "features", "services"] } },
            message:
              "Модуль нижележащего слоя (${from.type}) не может импортировать модуль вышележащего слоя (${to.type})",
          },
          {
            from: { type: "services" },
            disallow: { to: { type: ["app", "features"] } },
            message:
              "Модуль нижележащего слоя (${from.type}) не может импортировать модуль вышележащего слоя (${to.type})",
          },
          {
            from: { type: "features" },
            disallow: { to: { type: "app" } },
            message:
              "Модуль нижележащего слоя (${from.type}) не может импортировать модуль вышележащего слоя (${to.type})",
          },
          {
            to: { type: ["features", "services"] },
            allow: {
              to: { internalPath: ["index.(ts|tsx)", "*.page.tsx"] },
            },
            message:
              "Модуль (${to.type}) должен импортироваться через public API. Прямой импорт запрещён",
          },
        ],
      },
    ],
  },
};
