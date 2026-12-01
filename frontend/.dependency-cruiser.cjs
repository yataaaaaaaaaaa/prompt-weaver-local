// The frontend's module boundaries, checked by `npm run check:arch` (dependency-cruiser), part of `npm test` through
// src/architecture.test.ts. The layers (README, Architecture map):
//   domain/   pure logic: no React, no zustand, no Fluent, no store, no view, no side effect (the API's generated types and
//             defaults only: api/types.ts, api/*.gen.ts; the app's pure names: app/sections.ts);
//   stores/   one zustand store per domain (plus their action modules): domain/, api/, persistence/, services/ and the
//             app's pure names (app/sections.ts, app/keymap.json); never a view (features/, ui/, shell/) nor app logic;
//   ui/       the design system and shared views: never a feature, a store, the shell or the app logic;
//   features/ thin views: stores, ui, domain (and the API's types); never the shell;
//   shell/, app/  compose everything.
// And no dependency cycle anywhere (stores included).
/** @type {import('dependency-cruiser').IConfiguration} */
module.exports = {
	forbidden: [
		{
			name: 'no-circular',
			comment: 'No dependency cycle (a store depending on another one that depends back on it, a view importing its importer...).',
			severity: 'error',
			from: {},
			to: { circular: true, dependencyTypesNot: ['type-only'] },
		},
		{
			name: 'domain-is-pure',
			comment: 'src/domain is pure logic: no store, view, shell, app logic, side-effecting service or API client.',
			severity: 'error',
			from: { path: '^src/domain/' },
			to: { path: ['^src/(stores|features|ui|shell|services|persistence)/', '^src/app/(?!sections\\.ts$)', '^src/api/(client|taskSocket|config|clientId)\\.ts$'] },
		},
		{
			name: 'domain-has-no-framework',
			comment: 'src/domain never imports React, zustand or Fluent.',
			severity: 'error',
			from: { path: '^src/domain/' },
			to: { path: 'node_modules/(react|react-dom|zustand|@fluentui)/' },
		},
		{
			name: 'stores-use-domain-and-api',
			comment: 'Stores own state and side effects on top of domain/ and api/: never a view, and from app/ only its pure names.',
			severity: 'error',
			from: { path: '^src/stores/' },
			to: { path: ['^src/(features|ui|shell)/', '^src/app/(?!sections\\.ts$|keymap\\.json$)'] },
		},
		{
			name: 'ui-is-generic',
			comment: 'src/ui (the design system, shared views) never imports a feature, a store, the shell or the app logic.',
			severity: 'error',
			from: { path: '^src/ui/' },
			to: { path: ['^src/(features|stores|shell)/', '^src/app/(?!sections\\.ts$|keymap\\.json$|commands\\.ts$)'] },
		},
		{
			name: 'features-are-views',
			comment: 'Features are views over stores, ui and domain: never the shell.',
			severity: 'error',
			from: { path: '^src/features/' },
			to: { path: '^src/shell/' },
		},
	],
	options: {
		doNotFollow: { path: 'node_modules' },
		exclude: { path: ['\\.test\\.tsx?$', '^src/test/', 'schema\\.gen\\.ts$'] },
		tsPreCompilationDeps: true,
		tsConfig: { fileName: 'tsconfig.app.json' },
		enhancedResolveOptions: { exportsFields: ['exports'], conditionNames: ['import', 'require', 'node', 'default', 'types'] },
	},
};
