// What each edition ships. The app serves everything; wridge-frontend (packages/frontend, npm) serves the
// Figma tools of tools.mjs (no tools-app.mjs), these skills, and the frontend text of skills/ and AI_GUIDE.md
// (see editionText in skills.mjs). test/editions.test.mjs checks that the frontend text never points at
// a tool or skill this edition doesn't have.

export const FRONTEND_SKILLS = [
  // design
  "critique", "design-direction", "interaction-patterns", "prototyping", "responsive", "ui-visual", "ux-foundations", "vector-shapes",
  // design + motion / accessibility
  "accessibility", "motion", "motion-craft", "motion-landing",
  // frontend code from the design
  "design-to-code", "code-react-next", "code-html-css", "code-flutter", "interaction-code", "web-performance",
];
