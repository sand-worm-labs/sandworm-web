import type { NextPage } from "next";
import type { AppProps } from "next/app";
import type { ReactNode } from "react";
import type { UIMessage } from "ai";
import type {
  DataSourceStructureStateV3,
  ShowcaseCategoryStatus,
  ShowcaseGroup,
  ShowcaseLeadKind,
  ShowcaseNotebook,
  ShowcaseTab,
  ShowcaseTaxonomyEntry,
} from "@sandworm/types";

import { type DocumentRuntime, type UserSetting } from "@/generated/graphql";

export type NextPageWithLayout = NextPage & {
  getLayout?: () => ReactNode;
};

export type AppPropsWithLayout = AppProps & {
  Component: NextPageWithLayout;
};

export type ChildrenProps = {
  children: ReactNode;
};

export type IToken = {
  accessToken: string;
  refreshToken?: string;
};

export interface CurrentUserProps {
  currentUser?: {
    id?: string | null;
    name?: string | null;
    email?: string | null;
    image?: string | null;
    [key: string]: any;
  } | null;
}

export type Author = {
  id: string;
  username: string;
};

export interface Parameter {
  name: string;
  type: string;
  description: string;
  required: boolean;
}

export interface Query {
  id: string;
  title: string;
  description: string;
  creator: string;
  private: boolean;
  query: string;
  tags: string[];
  stared_by: string[];
  forked_from: string;
  forked_by: string[];
  forked: boolean;
  username?: string;
  image?: string;
}

export interface QueryPagination {
  total_records: number;
  current_page: number;
  total_pages: number;
  next_page: number | null;
  prev_page?: number | null;
}

export interface QueryResponse {
  page_items: Query[];
  pagination: QueryPagination;
}

export interface IFeatures {
  id: number;
  name: string;
  desc: string;
  bgText: string;
}

export type APIResponse<T = object> =
  | { success: true; data: T }
  | { success: false; error: string };

/* @user -- */
export interface SocialLinks {
  telegram: string;
  twitter: string;
  github: string;
  discord: string;
  email: string;
  instagram: string;
}

export interface Status {
  text: string;
  timestamp: number;
}

export interface Wallet {
  chain: string;
  address: string;
}

export interface User {
  id: string;
  email?: string | null;
  username?: string | null;
  firstName?: string | null;
  lastName?: string | null;
  fullName?: string | null;
  name?: string | null;
  avater?: string | null;
  isOnboarded?: boolean;
  followersCount?: number;
  followingCount?: number;
  __typename?: string;
  settings?: UserSetting | null;
}

export type FieldType = "string" | "integer" | "bigint";

export interface IChainEntity {
  name: string;
  description: string;
  live_preview: string;
  fields: Record<string, FieldType>;
}

export interface IChainEntitySet {
  raw: IChainEntity[];
  decoded: IChainEntity[];
  project: IChainEntity[];
}

export interface ChartProps {
  result: {
    columns: string[];
    data: Record<string, any>[];
  };
  title: string | undefined;
  chartType: string;
}

export type ExportFormat = "csv" | "json" | "parquet" | "clipboard";

export interface Chat {
  id: string;
  userId: string;
  createdAt: Date;
  messages: UIMessage[];
}

export interface IconProps {
  width?: number | string;
  height?: number | string;
  className?: string;
}

/* ╔════════════════════════════════════════════╗
   ║                Api Section                 ║
   ╚════════════════════════════════════════════╝ */

export type Document = {
  id: string;
  slug?: string | null;
  title: string;
  icon?: string;
  orderIndex: number;
  createdAt: Date;
  updatedAt: Date;
  deletedAt: Date | null;
  version: number;
  isSyncedWithYjs: boolean;
  workspaceId: string;
  parentId: string | null;
  runUnexecutedBlocks: boolean;
  runSQLSelection: boolean;
  shareLinksWithoutSidebar: boolean;
  // Optional: only fetched by queries that need to gate public dashboard
  // visibility (GetDocument, GetPublishedDocumentBySlug, UpdateDocument).
  // Other document-list queries don't select it.
  isDashboardPublic?: boolean;
  // Where python runs; chosen when the notebook is created.
  runtime?: DocumentRuntime;
  createdBy?: string;
};

export type ApiDocument = Document & {
  publishedAt: string | null;
  description: string | null;
  tags: string[];
  // Investigations a reader is offered next, written when it was published
  digDeeper?: string[];
  visibility?: "WORKSPACE" | "LINK" | "UNLISTED" | "PUBLIC";
  clock: number;
  appClock: number;
  appId: string;
  userAppClock: Record<string, number>;
  hasDashboard: boolean;
  authorId: string;
  author: {
    username: string | null;
    firstName: string | null;
    lastName: string | null;
    avater: string | null;
  } | null;
  forkCount: number;
  favoriteCount: number;
  isFavorite: boolean;
};

export type UserWorkspaceRole = "editor" | "viewer" | "admin";

export type Plan = "free" | "pro";

type Workspace = {
  id: string;
  name: string;
  source: string | null;
  useCases: string[];
  useContext: string | null;
  plan: Plan;
  ownerId: string;
  assistantModel: string;
  createdAt?: Date;
  updatedAt?: Date;
  secretsId?: string | null;
  icon?: string;
};

export type EnvironmentStatus =
  | "Running"
  | "Stopped"
  | "Failing"
  | "Starting"
  | "Stopping";

export type ApiUser = Omit<User, "passwordDigest" | "confirmedAt">;

export type WorkspaceUser = ApiUser & {
  workspaceId: string;
  workspaceName?: string;
  role: UserWorkspaceRole;
  joinedAt?: string | null;
};

export type ApiWorkspace = Workspace & {
  secrets: {
    hasAiModelApiKey: boolean;
  };
  users: any;
  // The one a person gets when they join, theirs alone (Individual, not Team)
  isPersonal?: boolean;
};

/* ───────────────────────────────
  Schedule
─────────────────────────────── */

export type HourlySchedule = {
  type: "HOURLY";
  documentId: string;
  minute: number;
  timezone: string;
};

export type DailySchedule = {
  type: "DAILY";
  documentId: string;
  hour: number;
  minute: number;
  timezone: string;
};

export type WeeklySchedule = {
  type: "WEEKLY";
  documentId: string;
  hour: number;
  minute: number;
  weekdays: number[];
  timezone: string;
};

export type MonthlySchedule = {
  type: "MONTHLY";
  documentId: string;
  hour: number;
  minute: number;
  days: number[];
  timezone: string;
};

export type CronSchedule = {
  type: "CRON";
  documentId: string;
  cron: string;
  timezone: string;
};

export type ScheduleParams =
  | HourlySchedule
  | DailySchedule
  | WeeklySchedule
  | MonthlySchedule
  | CronSchedule;

export type ExecutionSchedule = {
  id: string;
} & ScheduleParams;

export type ApiDeletedDocument = ApiDocument & {
  deletedAt: Date;
};

export type SessionUser = {
  id: string;
  email: string;
  name: string;
  picture: string | null;
  lastVisitedWorkspaceId: string;
  createdAt: string;
  updatedAt: string;
  roles: Record<string, UserWorkspaceRole>;
};

export type CreateSchedulePayload = {
  scheduleParams: ScheduleParams;
};

export type DataSourceStatus = {
  id: string;
  name: string;
  connStatus: "online" | "offline" | "checking";
  lastConnection: string | null;
  createdAt: string;
  updatedAt: string;
  disabled?: boolean;
};

export type DataSource =
  | { type: "duckdb"; data: DataSourceStatus }
  | { type: "sandwormcloud"; data: DataSourceStatus }
  | { type: "dune"; data: DataSourceStatus }
  | { type: "coinbase"; data: DataSourceStatus }
  | { type: "snowflake"; data: DataSourceStatus };

export type DataSourceType = DataSource["type"];

export type APIDataSource = DataSource & {
  structure: DataSourceStructureStateV3;
};

// =====================================
// ⬢  Showcase
// =====================================
// The notebook metadata, taxonomy entry and lead shapes are shared with the
// API (@sandworm/types). What follows them is what the pages build on top.
export type {
  NotebookShowcase,
  ShowcaseCategoryStatus,
  ShowcaseGroup,
  ShowcaseCommunityItem,
  ShowcaseHeroStat,
  ShowcaseKind,
  ShowcaseLeadInput,
  ShowcaseLeadKind,
  ShowcaseNotebook,
  ShowcaseTab,
  ShowcaseTaxonomyEntry,
} from "@sandworm/types";

export type ShowcaseGroupConfig = {
  id: ShowcaseGroup;
  label: string;
};

// The Showcase's groups and categories, as the API returns them.
export type ShowcaseTaxonomy = {
  groups: ShowcaseGroupConfig[];
  // The order chain filters appear in; chains not listed come after.
  chainOrder: string[];
  categories: ShowcaseTaxonomyEntry[];
};

// A taxonomy entry joined with the notebooks published under it.
export type ShowcaseCategoryCard = ShowcaseTaxonomyEntry & {
  status: ShowcaseCategoryStatus;
  chains: string[];
  // Where the covered activity happens, from the notebooks' country.
  countries: string[];
  protocols: string[];
  caseStudyCount: number;
};

// A protocol inside a category, with every notebook written about it there.
export type ShowcaseProject = {
  name: string;
  slug: string;
  notebooks: ShowcaseNotebook[];
};

export type ShowcaseGroupFilter = ShowcaseGroup | "all";

export type ShowcaseFilters = {
  group: ShowcaseGroupFilter;
  chain: string | null;
  search: string;
};

// One fixed section of a published template.
export type ShowcaseTemplateSection = {
  id: string;
  title: string | null;
  required: boolean;
  // Who provides it: the page around the notebook, or the notebook's author.
  by: "page" | "notebook";
  min?: number;
  max?: number;
};

export type ShowcaseTemplates = Record<
  "case_study" | "category",
  { sections: ShowcaseTemplateSection[] }
>;

// Everything the Showcase pages are laid out from. It lives in the database
// and comes from the API's getShowcaseConfig.
export type ShowcaseConfig = {
  taxonomy: ShowcaseTaxonomy;
  chains: Record<string, { color: string }>;
  // Each protocol's links by slug, as full URLs. A protocol with none is not listed.
  protocolLinks?: Record<string, ProtocolLinks>;
  templates: ShowcaseTemplates;
};

// Where a protocol lives online. Each is a full http(s) URL; the ones it does not have are left out.
export type ProtocolLinkKey =
  | "website"
  | "twitter"
  | "github"
  | "discord"
  | "telegram";
export type ProtocolLinks = Partial<Record<ProtocolLinkKey, string>>;

export type UtmParams = Record<string, string>;

export type ShowcaseEventName =
  | "case_study_view"
  | "notebook_open"
  | "followup_asked"
  | "signup"
  | "report_requested"
  | "coverage_requested"
  | "claim_requested"
  | "fork_created";

// What a lead form is asking for, and about what.
export type ShowcaseLeadTarget = {
  kind: ShowcaseLeadKind;
  category?: string;
  protocol?: string;
  notebookSlug?: string;
};
