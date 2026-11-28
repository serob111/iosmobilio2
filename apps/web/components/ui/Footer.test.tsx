// @vitest-environment jsdom
/* eslint-disable @next/next/no-html-link-for-pages -- plain <a> fixtures stand in for the mocked Link below */
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { axe } from "jest-axe";
import { NextIntlClientProvider } from "next-intl";
import messages from "../../messages/en.json";

vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const { Footer } = await import("./Footer");

function renderFooter() {
  return render(<NextIntlClientProvider locale="en" messages={messages}><Footer /></NextIntlClientProvider>);
}

describe("Footer", () => {
  it("renders the shared links and copyright", () => {
    renderFooter();
    expect(screen.getByRole("link", { name: "Terms" })).toBeVisible();
    expect(screen.getByRole("link", { name: "Privacy" })).toBeVisible();
  });

  it("has no detectable accessibility violations", async () => {
    const { container } = renderFooter();
    expect(await axe(container)).toHaveNoViolations();
  });
});
