// @vitest-environment jsdom
/* eslint-disable @next/next/no-html-link-for-pages -- plain <a> fixtures stand in for the mocked Link below */
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { axe } from "jest-axe";
import { vi } from "vitest";
import { NextIntlClientProvider } from "next-intl";
import messages from "../../messages/en.json";

vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
  usePathname: () => "/",
  useRouter: () => ({ replace: vi.fn() }),
}));

const { PublicHeader } = await import("./PublicHeader");

function renderHeader(element: React.ReactElement) {
  return render(<NextIntlClientProvider locale="en" messages={messages}>{element}</NextIntlClientProvider>);
}

describe("PublicHeader", () => {
  it("renders the shared public navigation and supplied actions", () => {
    renderHeader(<PublicHeader actions={<a href="/account">Account</a>} />);
    expect(screen.getByRole("link", { name: "Mobilio home" })).toBeVisible();
    expect(screen.getByRole("link", { name: "Pricing" })).toBeVisible();
    expect(screen.getByRole("link", { name: "Account" })).toBeVisible();
  });

  it("has no detectable accessibility violations", async () => {
    const { container } = renderHeader(<PublicHeader tone="onDark" />);
    expect(await axe(container)).toHaveNoViolations();
  });
});
