import { DEFAULT_FEATURES } from "@mobilio/config";
// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ProjectConfig } from "@mobilio/config";
import { ApiError } from "@/lib/apiClient";
import { ProjectConfigSchema } from "@mobilio/config";
import enMessages from "../../messages/en.json";
import { ProjectEditor } from "../../components/editor/ProjectEditor";
import { createDraftAdapter } from "../../components/editor/DraftAdapter";
import { createProjectAdapter } from "../../components/editor/ProjectAdapter";

type MessageDict = Record<string, unknown>;

function lookup(dict: MessageDict, key: string): unknown {
  return key.split(".").reduce<unknown>((value, part) => {
    if (value && typeof value === "object") return (value as MessageDict)[part];
    return undefined;
  }, dict);
}

// next-intl's real NextIntlClientProvider crashes under Vitest's module resolution
// ("Cannot read properties of null (reading 'useContext')" from use-intl's
// IntlProvider) â€” looks like an RSC/client package-export-condition mismatch specific
// to this bundler combination, not something these tests need to prove. Reading
// straight from the real messages/en.json gives the same real-translation coverage
// (a missing/renamed key still fails these tests) without depending on next-intl's
// React runtime at all.
vi.mock("next-intl", () => ({
  useTranslations: (namespace: string) => {
    const dict = lookup(enMessages as MessageDict, namespace) as MessageDict;
    const t = (key: string) => {
      const value = lookup(dict, key);
      return typeof value === "string" ? value : key;
    };
    t.has = (key: string) => typeof lookup(dict, key) === "string";
    return t;
  },
}));

const {
  updateDraftConfig,
  uploadDraftIcon,
  draftIconUrl,
  updateProjectConfig,
  uploadProjectIcon,
  projectIconUrl,
} = vi.hoisted(() => ({
  updateDraftConfig: vi.fn(async (config: ProjectConfig) => config),
  uploadDraftIcon: vi.fn(async () => {}),
  draftIconUrl: vi.fn((v?: number) => `http://api.test/drafts/me/icon?v=${v ?? ""}`),
  updateProjectConfig: vi.fn(async (_orgId: string, _projectId: string, config: ProjectConfig) => config),
  uploadProjectIcon: vi.fn(async () => {}),
  projectIconUrl: vi.fn(
    (orgId: string, projectId: string, v?: number) => `http://api.test/orgs/${orgId}/projects/${projectId}/icon?v=${v ?? ""}`,
  ),
}));

vi.mock("@/lib/apiClient", async () => ({
  ApiError: (await vi.importActual<typeof import("@/lib/apiClient")>("@/lib/apiClient")).ApiError,
  updateDraftConfig,
  uploadDraftIcon,
  draftIconUrl,
  updateProjectConfig,
  uploadProjectIcon,
  projectIconUrl,
  // Unused by this file's tests (ENABLE_BUILDS is unset), but ProjectAdapter imports
  // them unconditionally â€” must exist so the mocked module has every binding it expects.
  startBuild: vi.fn(),
  listBuilds: vi.fn(),
  getBuild: vi.fn(),
  buildIpaUrl: vi.fn(),
}));

function baseConfig(overrides: Partial<ProjectConfig> = {}): ProjectConfig {
  return {
    id: "cfg-1",
    name: "Original Name",
    slug: "original-name",
    bundleId: "am.mobilio.app.originalname",
    source: { type: "url", url: "https://example.test" },
    theme: { primary: "#4B2BE0", background: "#FFFFFF", statusBar: "dark" },
    tabs: [{ title: "Home", icon: "home", path: "/" }],
    features: structuredClone(DEFAULT_FEATURES),
    allowedDomains: ["example.test"],
    trial: true,
    ...overrides,
  };
}

function renderWithIntl(ui: React.ReactElement) {
  return render(ui);
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("ProjectEditor with DraftAdapter", () => {
  it("persists appearance settings through the real schema and draft adapter", async () => {
    const user = userEvent.setup();
    renderWithIntl(<ProjectEditor adapter={createDraftAdapter("http://proxy.test", baseConfig())} />);
    await user.click(screen.getByRole("button", { name: "Appearance" }));
    await user.click(screen.getByLabelText("Show app name under logo"));
    await user.clear(screen.getByLabelText("Message"));
    await user.type(screen.getByLabelText("Message"), "Please reconnect");
    await user.click(screen.getByLabelText("Welcome screens"));
    await user.click(screen.getByRole("button", { name: "+ Add screen (up to 3)" }));
    await user.click(screen.getByRole("button", { name: "Save" }));
    const saved = ProjectConfigSchema.parse(updateDraftConfig.mock.calls[0]![0]);
    expect(saved.nativeScreens).toMatchObject({
      launch: { showName: false }, offline: { message: "Please reconnect" },
      onboarding: { enabled: true, slides: [{ title: "Welcome" }] },
    });
    await user.click(screen.getByRole("button", { name: "Offline" }));
    expect(screen.getAllByText("Please reconnect").length).toBeGreaterThan(0);
  }, 15000);
  it("updates the preview before saving and preserves its iframe across sections", async () => {
    const user = userEvent.setup();
    renderWithIntl(<ProjectEditor adapter={createDraftAdapter("http://proxy.test", baseConfig())} />);
    const frame = screen.getByTitle("Home");
    await user.clear(screen.getByLabelText("App name"));
    await user.type(screen.getByLabelText("App name"), "Live name");
    expect(screen.getByText("Live name")).toBeVisible();
    expect(updateDraftConfig).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "App Store" }));
    expect(screen.getByText("Soon")).toBeVisible();
    expect(screen.getByTitle("Home")).toBe(frame);
    await user.click(screen.getByRole("button", { name: "General" }));
    expect(screen.getByLabelText("App name")).toHaveValue("Live name");
  });
  it("renders the initial config and has no Builds section (drafts never build)", () => {
    const adapter = createDraftAdapter("http://proxy.test", baseConfig());
    renderWithIntl(<ProjectEditor adapter={adapter} />);

    expect(screen.getByDisplayValue("Original Name")).toBeInTheDocument();
    expect(screen.queryByText("Build .ipa")).not.toBeInTheDocument();
  });

  it("saving an edited name calls updateDraftConfig with the new value and shows Saved", async () => {
    const user = userEvent.setup();
    const adapter = createDraftAdapter("http://proxy.test", baseConfig());
    renderWithIntl(<ProjectEditor adapter={adapter} />);

    const nameInput = screen.getByDisplayValue("Original Name");
    await user.clear(nameInput);
    await user.type(nameInput, "Renamed Draft");
    await user.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => expect(updateDraftConfig).toHaveBeenCalledTimes(1));
    expect(updateDraftConfig.mock.calls[0]![0]).toMatchObject({ name: "Renamed Draft" });
    expect(await screen.findByText("Saved")).toBeInTheDocument();
  });

  it("adding and removing a tab changes the tab count", async () => {
    const user = userEvent.setup();
    const adapter = createDraftAdapter("http://proxy.test", baseConfig());
    renderWithIntl(<ProjectEditor adapter={adapter} />);

    expect(screen.getAllByLabelText("Title")).toHaveLength(1);
    await user.click(screen.getByRole("button", { name: "+ Add tab" }));
    expect(screen.getAllByLabelText("Title")).toHaveLength(2);

    await user.click(screen.getAllByRole("button", { name: /remove/i })[0]!);
    expect(screen.getAllByLabelText("Title")).toHaveLength(1);
  });

  it("uploading a file calls uploadDraftIcon and bumps the icon's cache-busting version", async () => {
    const user = userEvent.setup();
    const adapter = createDraftAdapter("http://proxy.test", baseConfig());
    renderWithIntl(<ProjectEditor adapter={adapter} />);

    await user.click(screen.getByRole("button", { name: "Appearance" }));
    const file = new File(["fake-bytes"], "icon.png", { type: "image/png" });
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    await user.upload(input, file);

    await waitFor(() => expect(uploadDraftIcon).toHaveBeenCalledWith(file));
    // draftIconUrl is called once on mount (v=0 via useState(0)) and once more with a
    // fresh version after the upload resolves.
    await waitFor(() => expect(draftIconUrl.mock.calls.length).toBeGreaterThanOrEqual(2));
  });
});

describe("ProjectEditor with ProjectAdapter", () => {
  const ORG_ID = "org-1";
  const PROJECT_ID = "project-1";
  it("saves native settings, reflects the scanner immediately and associates server errors with the field", async () => {
    const user = userEvent.setup();
    renderWithIntl(<ProjectEditor adapter={createProjectAdapter(ORG_ID, PROJECT_ID, "http://proxy.test", baseConfig())} />);
    await user.click(screen.getByRole("button", { name: "Features" }));
    await user.click(screen.getByLabelText("Scanner"));
    await user.selectOptions(screen.getByLabelText("Show scanner as"), "tab");
    expect(screen.getByRole("button", { name: "Scanner" })).toBeVisible();
    await user.type(screen.getByLabelText("Address template for non-URL codes"), "invalid");
    updateProjectConfig.mockRejectedValueOnce(new ApiError("VALIDATION_ERROR", "Invalid config", [{ path: ["features", "scanner", "codeUrlTemplate"], code: "custom" }]));
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Check this value.")).toBeVisible();
    expect(screen.getByLabelText("Address template for non-URL codes")).toHaveAttribute("aria-invalid", "true");
    expect(updateProjectConfig).toHaveBeenCalledWith(ORG_ID, PROJECT_ID, expect.objectContaining({ features: expect.objectContaining({ scanner: expect.objectContaining({ enabled: true, placement: "tab" }) }) }));
  });

  beforeEach(() => {
    delete process.env.NEXT_PUBLIC_ENABLE_BUILDS;
  });

  it("renders the initial config and has no Builds section when NEXT_PUBLIC_ENABLE_BUILDS is unset", () => {
    const adapter = createProjectAdapter(ORG_ID, PROJECT_ID, "http://proxy.test", baseConfig({ name: "A Project" }));
    renderWithIntl(<ProjectEditor adapter={adapter} />);

    expect(screen.getByDisplayValue("A Project")).toBeInTheDocument();
    expect(screen.queryByText("Build .ipa")).not.toBeInTheDocument();
    expect(adapter.builds).toBeUndefined();
  });

  it("saving an edited name calls updateProjectConfig scoped to the org/project", async () => {
    const user = userEvent.setup();
    const adapter = createProjectAdapter(ORG_ID, PROJECT_ID, "http://proxy.test", baseConfig());
    renderWithIntl(<ProjectEditor adapter={adapter} />);

    const nameInput = screen.getByDisplayValue("Original Name");
    await user.clear(nameInput);
    await user.type(nameInput, "Renamed Project");
    await user.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => expect(updateProjectConfig).toHaveBeenCalledTimes(1));
    expect(updateProjectConfig).toHaveBeenCalledWith(ORG_ID, PROJECT_ID, expect.objectContaining({ name: "Renamed Project" }));
  });

  it("uploading a file calls uploadProjectIcon scoped to the org/project", async () => {
    const user = userEvent.setup();
    const adapter = createProjectAdapter(ORG_ID, PROJECT_ID, "http://proxy.test", baseConfig());
    renderWithIntl(<ProjectEditor adapter={adapter} />);

    await user.click(screen.getByRole("button", { name: "Appearance" }));
    const file = new File(["fake-bytes"], "icon.png", { type: "image/jpeg" });
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    await user.upload(input, file);

    await waitFor(() => expect(uploadProjectIcon).toHaveBeenCalledWith(ORG_ID, PROJECT_ID, file));
  });
});

