/**
 * Fetches FINOS CCC catalog data from GitHub and caches to disk.
 *
 * Strategy:
 *  1. Use the Git Trees API (1 call) to discover all YAML files under catalogs/
 *  2. Fetch YAML content via raw.githubusercontent.com (no rate limit)
 *  3. Cache the parsed dataset to a local JSON file
 *  4. On subsequent starts, load from cache unless stale
 */

import * as fs from "node:fs";
import * as path from "node:path";
import * as os from "node:os";
import * as yaml from "js-yaml";
import type {
  CCCCategory,
  CCCService,
  CCCServiceMetadata,
  CCCDataset,
  CCCCacheFile,
  CCCControl,
  CCCThreat,
  CCCCapability,
  CCCImportedGroup,
} from "./types.js";

const REPO_OWNER = "finos";
const REPO_NAME = "common-cloud-controls";
const DEFAULT_REF = "main";
const CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour

function getCacheDir(): string {
  const dir = path.join(os.homedir(), ".cache", "mcp-ccc");
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function getCachePath(): string {
  return path.join(getCacheDir(), "dataset.json");
}

function githubHeaders(): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: "application/vnd.github.v3+json",
    "User-Agent": "mcp-ccc",
  };
  const token = process.env.GITHUB_TOKEN;
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

async function fetchWithRetry(
  url: string,
  opts: RequestInit,
  retries = 3
): Promise<Response> {
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, opts);
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}: ${res.statusText} — ${url}`);
      }
      return res;
    } catch (err) {
      if (attempt === retries) throw err;
      const delay = attempt * 1000;
      console.error(`Retry ${attempt}/${retries} for ${url} in ${delay}ms`);
      await new Promise((r) => setTimeout(r, delay));
    }
  }
  throw new Error("unreachable");
}

async function fetchJSON(url: string): Promise<unknown> {
  const res = await fetchWithRetry(url, { headers: githubHeaders() });
  return res.json();
}

async function fetchText(url: string): Promise<string> {
  const res = await fetchWithRetry(url, {
    headers: { "User-Agent": "mcp-ccc" },
  });
  return res.text();
}

function rawURL(ref: string, filePath: string): string {
  return `https://raw.githubusercontent.com/${REPO_OWNER}/${REPO_NAME}/${ref}/${filePath}`;
}

interface TreeEntry {
  path: string;
  mode: string;
  type: string;
  sha: string;
  size?: number;
}

interface TreeResponse {
  sha: string;
  tree: TreeEntry[];
  truncated: boolean;
}

/** Discover all YAML file paths under catalogs/ using the Git Trees API. */
async function fetchTree(
  ref: string
): Promise<{ treeSha: string; yamlPaths: string[] }> {
  const url = `https://api.github.com/repos/${REPO_OWNER}/${REPO_NAME}/git/trees/${ref}?recursive=1`;
  const data = (await fetchJSON(url)) as TreeResponse;

  if (data.truncated) {
    console.error(
      "Warning: GitHub tree response was truncated. Some files may be missing."
    );
  }

  const yamlPaths = data.tree
    .filter(
      (e) =>
        e.type === "blob" &&
        e.path.startsWith("catalogs/") &&
        e.path.endsWith(".yaml")
    )
    .map((e) => e.path);

  return { treeSha: data.sha, yamlPaths };
}

/** Resolve the HEAD commit SHA for a ref. */
async function resolveRef(ref: string): Promise<string> {
  const url = `https://api.github.com/repos/${REPO_OWNER}/${REPO_NAME}/commits/${ref}`;
  const data = (await fetchJSON(url)) as { sha: string };
  return data.sha;
}

/** Group YAML paths by service directory. */
function groupByService(
  yamlPaths: string[]
): Map<string, Map<string, string>> {
  const services = new Map<string, Map<string, string>>();

  for (const p of yamlPaths) {
    // e.g. "catalogs/storage/object/controls.yaml" -> dir = "catalogs/storage/object"
    const dir = path.posix.dirname(p);
    const filename = path.posix.basename(p);

    // Skip top-level catalogs/ files (like categories.yaml) for service grouping
    const parts = dir.split("/");
    if (parts.length < 3) continue;
    // Skip test files
    if (p.includes("/tests/")) continue;

    if (!services.has(dir)) {
      services.set(dir, new Map());
    }
    services.get(dir)!.set(filename, p);
  }

  return services;
}

function parseYaml<T>(text: string): T {
  return yaml.load(text) as T;
}

/** Fetch and parse the full CCC dataset from GitHub. */
export async function fetchDataset(
  ref: string = DEFAULT_REF
): Promise<CCCDataset> {
  console.error(`Fetching CCC data from GitHub (ref: ${ref})...`);

  // Resolve commit SHA first (1 API call)
  const commitSha = await resolveRef(ref);
  console.error(`Resolved ref '${ref}' → ${commitSha.slice(0, 8)}`);

  // Then get tree using the resolved SHA (1 API call)
  const { yamlPaths } = await fetchTree(commitSha);
  console.error(`Found ${yamlPaths.length} YAML files in catalogs/`);

  // Fetch categories.yaml via raw.githubusercontent.com (no rate limit)
  const categoriesPath = yamlPaths.find(
    (p) => p === "catalogs/categories.yaml"
  );
  let categories: CCCCategory[] = [];
  if (categoriesPath) {
    const text = await fetchText(rawURL(commitSha, categoriesPath));
    const parsed = parseYaml<{ categories: CCCCategory[] }>(text);
    categories = parsed.categories ?? [];
  }

  // Group remaining YAML by service directory
  const serviceGroups = groupByService(yamlPaths);

  // Fetch service YAML files in small sequential batches to avoid TLS issues
  const services: CCCService[] = [];
  const serviceEntries = Array.from(serviceGroups.entries());
  const batchSize = 3;

  for (let i = 0; i < serviceEntries.length; i += batchSize) {
    const batch = serviceEntries.slice(i, i + batchSize);
    const results = await Promise.all(
      batch.map(async ([dir, files]) => fetchService(commitSha, dir, files))
    );
    services.push(...results.filter((s): s is CCCService => s !== null));
  }

  const dataset: CCCDataset = {
    categories,
    services,
    ref,
    commitSha,
    fetchedAt: new Date().toISOString(),
  };

  // Write to disk cache
  const cacheFile: CCCCacheFile = { version: 1, dataset };
  fs.writeFileSync(getCachePath(), JSON.stringify(cacheFile), "utf-8");
  console.error(
    `Cached ${services.length} services (${commitSha.slice(0, 8)})`
  );

  return dataset;
}

async function fetchService(
  commitSha: string,
  dir: string,
  files: Map<string, string>
): Promise<CCCService | null> {
  try {
    // Metadata is required
    const metadataPath = files.get("metadata.yaml");
    if (!metadataPath) return null;

    const fetches: Promise<string>[] = [];
    const fileKeys: string[] = [];

    for (const [filename, filepath] of files) {
      fileKeys.push(filename);
      fetches.push(fetchText(rawURL(commitSha, filepath)));
    }

    const texts = await Promise.all(fetches);
    const fileContents = new Map<string, string>();
    for (let i = 0; i < fileKeys.length; i++) {
      fileContents.set(fileKeys[i], texts[i]);
    }

    const metadataRaw = parseYaml<{ metadata: CCCServiceMetadata }>(
      fileContents.get("metadata.yaml")!
    );
    const metadata = metadataRaw.metadata;

    // Parse controls
    let controls: CCCControl[] = [];
    let importedControls: CCCImportedGroup[] = [];
    if (fileContents.has("controls.yaml")) {
      const parsed = parseYaml<{
        controls?: CCCControl[];
        "imported-controls"?: CCCImportedGroup[];
      }>(fileContents.get("controls.yaml")!);
      controls = parsed.controls ?? [];
      importedControls = parsed["imported-controls"] ?? [];
    }

    // Parse threats
    let threats: CCCThreat[] = [];
    let importedThreats: CCCImportedGroup[] = [];
    if (fileContents.has("threats.yaml")) {
      const parsed = parseYaml<{
        threats?: CCCThreat[];
        "imported-threats"?: CCCImportedGroup[];
      }>(fileContents.get("threats.yaml")!);
      threats = parsed.threats ?? [];
      importedThreats = parsed["imported-threats"] ?? [];
    }

    // Parse capabilities
    let capabilities: CCCCapability[] = [];
    let importedCapabilities: CCCImportedGroup[] = [];
    if (fileContents.has("capabilities.yaml")) {
      const parsed = parseYaml<{
        capabilities?: CCCCapability[];
        "imported-capabilities"?: CCCImportedGroup[];
      }>(fileContents.get("capabilities.yaml")!);
      capabilities = parsed.capabilities ?? [];
      importedCapabilities = parsed["imported-capabilities"] ?? [];
    }

    return {
      path: dir,
      metadata,
      controls,
      importedControls,
      threats,
      importedThreats,
      capabilities,
      importedCapabilities,
    };
  } catch (err) {
    console.error(`Warning: failed to load service at ${dir}:`, err);
    return null;
  }
}

/** Load dataset from cache or fetch fresh from GitHub. */
export async function loadDataset(
  ref: string = DEFAULT_REF
): Promise<CCCDataset> {
  const cachePath = getCachePath();

  // Try loading from cache
  if (fs.existsSync(cachePath)) {
    try {
      const raw = fs.readFileSync(cachePath, "utf-8");
      const cache: CCCCacheFile = JSON.parse(raw);

      if (cache.version === 1 && cache.dataset) {
        const age = Date.now() - new Date(cache.dataset.fetchedAt).getTime();
        if (age < CACHE_TTL_MS && cache.dataset.ref === ref) {
          console.error(
            `Loaded CCC data from cache (${cache.dataset.commitSha.slice(0, 8)}, ${Math.round(age / 60000)}m old)`
          );
          return cache.dataset;
        }
        console.error("Cache is stale, refreshing...");
      }
    } catch {
      console.error("Cache corrupted, refreshing...");
    }
  }

  return fetchDataset(ref);
}
