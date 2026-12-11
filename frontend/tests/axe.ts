import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";

// Serious and critical WCAG 2.0/2.1 A and AA problems on the page as it is now.
// Each entry names the rule and the elements, so a failing test says what to fix.
export async function seriousAccessibilityProblems(page: Page) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  return violations
    .filter((violation) => violation.impact === "serious" || violation.impact === "critical")
    .map((violation) => ({
      rule: violation.id,
      impact: violation.impact,
      elements: violation.nodes.map((node) => node.target.join(" ")),
    }));
}
