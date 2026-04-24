/** Types for FINOS CCC YAML catalog data. */

export interface CCCCategory {
  id: string;
  name: string;
  description: string;
}

export interface CCCServiceMetadata {
  id: string;
  title: string;
  description: string;
  version: string;
  "mapping-references"?: Array<{
    id: string;
    title: string;
    version: string;
  }>;
}

export interface CCCCapability {
  id: string;
  title: string;
  description: string;
}

export interface CCCImportedEntry {
  "reference-id": string;
  remarks?: string;
}

export interface CCCImportedGroup {
  "reference-id": string;
  entries: CCCImportedEntry[];
}

export interface CCCThreat {
  id: string;
  title: string;
  description: string;
  capabilities?: CCCImportedGroup[];
  "external-mappings"?: CCCImportedGroup[];
}

export interface CCCControlTest {
  id: string;
  title: string;
  description?: string;
}

export interface CCCControl {
  id: string;
  title: string;
  description: string;
  "control-family"?: string;
  nist_csf?: string;
  test_requirements?: CCCControlTest[];
  threats?: CCCImportedGroup[];
  capabilities?: CCCImportedGroup[];
}

/** Parsed data for a single CCC service (e.g., Object Storage). */
export interface CCCService {
  /** Directory path relative to repo root (e.g. "catalogs/storage/object") */
  path: string;
  metadata: CCCServiceMetadata;
  controls: CCCControl[];
  importedControls: CCCImportedGroup[];
  threats: CCCThreat[];
  importedThreats: CCCImportedGroup[];
  capabilities: CCCCapability[];
  importedCapabilities: CCCImportedGroup[];
}

/** The full CCC dataset loaded in memory. */
export interface CCCDataset {
  categories: CCCCategory[];
  services: CCCService[];
  /** Git ref used to fetch (branch, tag, or SHA) */
  ref: string;
  /** Commit SHA at time of fetch */
  commitSha: string;
  /** ISO timestamp when data was fetched */
  fetchedAt: string;
}

/** Disk cache format */
export interface CCCCacheFile {
  version: 1;
  dataset: CCCDataset;
}
