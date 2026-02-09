/**
 * Import pipeline types (spec §1.2, §2.1, §2.4, §8.1).
 */

export type PageType = "certification" | "course" | "learning-path" | "tutorial" | "documentation" | "unknown";
export type ProviderId = "microsoft-learn" | "coursera" | "udemy" | "youtube" | "generic";

export interface PageAnalysis {
  pageType: PageType;
  title: string;
  provider: ProviderId;
  syllabusUrl: string | null;
  moduleListUrl: string | null;
  tocUrl: string | null;
  visibleStructure: {
    domains: Array<{ name: string; weight: string | null; description: string | null }>;
    moduleCount: number | null;
    estimatedDuration: string | null;
  } | null;
  pagination: {
    hasMultiplePages: boolean;
    nextPageUrl: string | null;
    totalPages: number | null;
    pagePattern: string | null;
  };
  potentialContentUrls: string[];
}

export interface ContentPageAnalysis {
  isContentPage: boolean;
  confidence: number;
  pageTitle: string;
  mainTopics: string[];
  linkedContentUrls: string[];
  isPartOfSeries: boolean;
  seriesPosition: number | null;
  nextInSeries: string | null;
  prevInSeries: string | null;
}

export interface Topic {
  id: string;
  name: string;
  subtopics: string[];
  sourceUrls: string[];
}

export interface Domain {
  id: string;
  name: string;
  weight: string | null;
  topics: Topic[];
}

export interface CourseStructure {
  title: string;
  description: string;
  domains: Domain[];
}

export interface ContentDiscovery {
  allContentUrls: string[];
  structure: CourseStructure;
  metadata: {
    totalPages: number;
    provider: string;
    lastUpdated: string | null;
  };
}

export type ImportStatus = "discovering" | "fetching" | "analyzing" | "generating" | "complete" | "error";

export interface ImportState {
  id: string;
  status: ImportStatus;
  seedUrl: string;
  startedAt: string;
  completedAt: string | null;
  progress: {
    phase: string;
    current: number;
    total: number;
    message: string;
  };
  discovery: {
    pagesFound: number;
    pagesFetched: number;
    pagesSkipped: number;
    errors: Array<{ url: string; error: string }>;
  };
  generation: {
    notesPlanned: number;
    notesGenerated: number;
    errors: Array<{ path: string; error: string }>;
  };
  result: {
    rootFolder: string;
    totalNotes: number;
    totalSources: number;
  } | null;
}

export type ProgressCallback = (state: ImportState) => void;
