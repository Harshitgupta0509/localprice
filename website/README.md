# LocalPrice public landing page

This is a dependency-free static V1 sales site. Serve `website/` from any static host and route `/docs` to the deployed API documentation. Replace the placeholder `@localprice.example` contact addresses before publishing.

The copy deliberately avoids conversion guarantees and presents the initial plans as evolving V1 pricing.

## Animated currency-convergence hero

The hero is a reusable, dependency-free component:

- `components/currency-convergence.js` owns scroll progress, easing, responsive coin layouts, and lifecycle cleanup.
- `components/currency-convergence.css` owns the metallic CSS-3D coins, depth, trails, background, INR reveal, and responsive/reduced-motion behavior.
- `index.html` supplies semantic content and coin symbols; there are no raster placeholders or heavy WebGL assets.

Tune `speed` when initializing (`initCurrencyConvergence(undefined, { speed: 0.9 })`), change the section's `height` to lengthen/shorten the narrative, or adjust `DESKTOP_LAYOUT` / `MOBILE_LAYOUT` positions. Motion is limited to transforms and opacity inside one requestAnimationFrame update, and reduced-motion users receive the final INR state without a long pinned animation.
