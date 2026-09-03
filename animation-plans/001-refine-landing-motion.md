# 001 — Refine landing motion and currency convergence

- **Status**: DONE
- **Commit**: unborn (repository has no commit yet)
- **Severity**: HIGH
- **Category**: performance, easing, physicality, cohesion
- **Estimated scope**: 5 files, medium

## Problem

The landing hero explains the product, so animation is appropriate, but its current ingredients make the conversion feel synthetic rather than premium.

`website/components/currency-convergence.js:83-116` updates multiple inherited CSS variables per frame, while `website/components/currency-convergence.css:1` animates each trail's width. Raw scroll progress is applied immediately, so wheel and trackpad input produces visible stepping. Coins rotate more than 200 degrees, shrink to 0.46, and fade while the INR object grows from 0.28, which reads as replacement rather than transformation.

The remaining landing page has no cohesive motion tokens, no press feedback, and no restrained reveal hierarchy.

## Target

- Smooth target scroll progress with an interruptible requestAnimationFrame damping loop.
- Write `transform` and `opacity` directly to each moving element.
- Keep trail geometry fixed and animate only `transform: rotate(...) scaleX(...)` and opacity.
- Move coins along gentle quadratic curves, limit rotation, converge briefly as a physical stack, and reveal INR from `scale(0.92)` plus opacity.
- Use `--ease-out: cubic-bezier(0.23, 1, 0.32, 1)` and `--ease-in-out: cubic-bezier(0.77, 0, 0.175, 1)`.
- Add 140ms press feedback, hover motion only inside `@media (hover:hover) and (pointer:fine)`, and 50ms staggered section reveals.
- Under `prefers-reduced-motion`, render the final explanatory state and keep only opacity/color feedback.

## Repo conventions to follow

- The site is dependency-free HTML, CSS, and ES modules.
- Motion logic belongs in `website/components/`; global landing styles remain in `website/styles.css`.
- The hero already separates outer scroll positioning from inner decorative floating, so preserve that composition.

## Steps

1. Rewrite `website/components/currency-convergence.js` around a target/current progress loop with time-correct damping and direct element transforms.
2. Refine `website/components/currency-convergence.css`: quieter metallic materials, smaller idle movement, fixed transform-scaled paths, coherent INR reveal, and complete reduced-motion behavior.
3. Add `website/components/site-motion.js` to progressively enhance below-fold content with IntersectionObserver and 50ms card staggering.
4. Rewrite `website/styles.css` with shared motion tokens, restrained card depth, press feedback, pointer-gated hover states, and reveal classes.
5. Update `website/index.html` with the final INR proof detail and initialize both modules.

## Boundaries

- Do not add a dependency or WebGL renderer.
- Do not change LocalPrice product claims, plan prices, API behavior, or documentation content.
- Do not animate layout properties.
- Do not add hover transforms on touch devices.

## Verification

- **Mechanical**: `node --check website/components/currency-convergence.js` and `node --check website/components/site-motion.js` both pass.
- **Feel check**: inspect the hero at initial, 35%, 65%, and 100% scroll. Coins must remain readable initially, converge without a sudden speed change, briefly read as one stack, and yield to the INR result without popping.
- Reverse scroll direction mid-transition and confirm motion retargets continuously.
- Emulate reduced motion and confirm the final INR state is immediately legible without spatial movement.
- Test desktop and 390px mobile widths; confirm no overflow or clipped controls.
- **Done when**: the narrative clearly reads “five currencies become one verified INR quote,” and all continuous motion is transform/opacity based.
