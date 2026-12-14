import { validateRoster } from '../game/matchLogic';
import {
  GameEditionId,
  MultiRoundGameConfig,
  RosterConfig,
  TeacherEntry,
  TreeEntry,
} from '../game/types';
import {
  DEFAULT_BADGE_LOGO_URL,
  sanitizePlainText,
  toPublishedAssetPath,
  validateCustomImageUrl,
} from './assetPaths';
import {
  buildSafeUploadAssetPaths,
  formatShortTimestamp,
} from './imageProcessor';
import { OG_LIVE_FILENAME, OG_LIVE_REPO_PATH } from './ogBannerGenerator';

export const GITHUB_REPO_OWNER = 'glowsocial-uk';
export const GITHUB_REPO_NAME = 'ceroc-christmas-tree-game';
export const GITHUB_BRANCH = 'main';
export const GITHUB_API_BASE = `https://api.github.com/repos/${GITHUB_REPO_OWNER}/${GITHUB_REPO_NAME}`;
export const PUBLISHED_DATA_PATH = 'src/data/publishedGameData.json';
export const INDEX_HTML_PATH = 'index.html';
export const PUBLIC_BASE_URL = `https://${GITHUB_REPO_OWNER}.github.io/${GITHUB_REPO_NAME}/`;
export const GITHUB_ACTIONS_URL = `https://github.com/${GITHUB_REPO_OWNER}/${GITHUB_REPO_NAME}/actions`;

export const MAX_CONCURRENT_BLOB_UPLOADS = 4;

export interface GitHubRepoTarget {
  owner: string;
  repo: string;
  fullName: string;
  branch: string;
  apiBase: string;
  publicBaseUrl: string;
  actionsUrl: string;
  isProduction: boolean;
}

export interface PublishProgressUpdate {
  phase: 'validating' | 'connecting' | 'blobs' | 'committing' | 'done';
  stepMessage: string;
  completed: number;
  total: number;
  percent: number;
}

export function detectGitHubRepoTarget(hostname?: string): GitHubRepoTarget {
  const host = (
    hostname !== undefined
      ? hostname
      : typeof window !== 'undefined'
        ? window.location.hostname
        : ''
  )
    .trim()
    .toLowerCase();

  const isProduction = host.includes('ceroc-socials');
  const owner = isProduction ? 'Ceroc-Socials' : 'glowsocial-uk';
  const publicHost = isProduction
    ? 'ceroc-socials.github.io'
    : 'glowsocial-uk.github.io';

  return {
    owner,
    repo: GITHUB_REPO_NAME,
    fullName: `${owner}/${GITHUB_REPO_NAME}`,
    branch: GITHUB_BRANCH,
    apiBase: `https://api.github.com/repos/${owner}/${GITHUB_REPO_NAME}`,
    publicBaseUrl: `https://${publicHost}/${GITHUB_REPO_NAME}/`,
    actionsUrl: `https://github.com/${owner}/${GITHUB_REPO_NAME}/actions`,
    isProduction,
  };
}

const DATA_URL_EXTRACT_RE = /^data:image\/(png|jpeg|jpg|webp|gif);base64,([A-Za-z0-9+/=]+)$/i;

export interface PendingUploadBlob {
  repoPath: string;
  publishedPath: string;
  base64Content: string;
}

export interface PublishPayloadPlan {
  uploads: PendingUploadBlob[];
  publishedDataJson: string;
  publishedRoster: RosterConfig;
  ogBannerUpload?: PendingUploadBlob;
}

export interface MultiRoundPublishPayloadPlan {
  uploads: PendingUploadBlob[];
  publishedDataJson: string;
  publishedConfig: MultiRoundGameConfig;
  ogBannerUpload?: PendingUploadBlob;
}

export interface PublishResult {
  commitSha: string;
  commitUrl: string;
  uploadedFilesCount: number;
  pairCount: number;
  round1Count?: number;
  round2Count?: number;
  defaultRound?: GameEditionId;
  ogImageUpdated: boolean;
  repoFullName: string;
  actionsUrl: string;
}

function slugifySegment(raw: string, fallback: string): string {
  const cleaned = sanitizePlainText(raw)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 28);
  return cleaned || fallback;
}

function fnv1aHex(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

function extFromMimeSubtype(subtype: string): string {
  const lower = subtype.toLowerCase();
  if (lower === 'jpeg' || lower === 'jpg') return 'jpg';
  if (lower === 'png') return 'png';
  if (lower === 'webp') return 'webp';
  if (lower === 'gif') return 'gif';
  return 'jpg';
}

function decodeBase64Utf8(base64: string): string {
  const clean = base64.replace(/\s+/g, '');
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

/**
 * Updates Open Graph & Twitter preview meta tags inside index.html so social
 * platforms pick up the fresh 1200x630 live banner with a cache-busting timestamp.
 */
export function updateIndexHtmlOgTags(
  html: string,
  timestamp: number,
  publicBaseUrl: string = PUBLIC_BASE_URL,
): string {
  const normalizedBase = publicBaseUrl.endsWith('/')
    ? publicBaseUrl
    : `${publicBaseUrl}/`;
  const versionStamp = Math.max(1, Math.floor(timestamp));
  const liveOgImageUrl = `${normalizedBase}${OG_LIVE_FILENAME}?v=${versionStamp}`;

  let updated = html;

  const replaceMetaTag = (
    attrName: 'property' | 'name',
    attrValue: string,
    newContent: string,
  ) => {
    const escapedAttr = attrValue.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const pattern = new RegExp(
      `(<meta\\s+[^>]*${attrName}=["']${escapedAttr}["'][^>]*\\scontent=)["'][^"']*["']([^>]*>)`,
      'i',
    );
    if (pattern.test(updated)) {
      updated = updated.replace(pattern, `$1"${newContent}"$2`);
      return;
    }

    const reversePattern = new RegExp(
      `(<meta\\s+[^>]*content=)["'][^"']*["']([^>]*${attrName}=["']${escapedAttr}["'][^>]*>)`,
      'i',
    );
    if (reversePattern.test(updated)) {
      updated = updated.replace(reversePattern, `$1"${newContent}"$2`);
      return;
    }

    updated = updated.replace(
      /<\/head>/i,
      `    <meta ${attrName}="${attrValue}" content="${newContent}" />\n  </head>`,
    );
  };

  replaceMetaTag('property', 'og:image', liveOgImageUrl);
  replaceMetaTag('property', 'og:image:secure_url', liveOgImageUrl);
  replaceMetaTag('property', 'og:image:type', 'image/jpeg');
  replaceMetaTag('property', 'og:image:width', '1200');
  replaceMetaTag('property', 'og:image:height', '630');
  replaceMetaTag('name', 'twitter:image', liveOgImageUrl);

  return updated;
}

export function validateRosterForPublish(
  roster: RosterConfig,
  editionLabel?: string,
): { valid: boolean; error?: string } {
  const prefix = editionLabel ? `${editionLabel} — ` : '';
  const baseCheck = validateRoster(roster.teachers, roster.trees);
  if (!baseCheck.valid) {
    return { valid: false, error: `${prefix}${baseCheck.errors[0]}` };
  }

  const treeById = new Map(roster.trees.map((tr) => [tr.id, tr]));

  for (let i = 0; i < roster.teachers.length; i++) {
    const teacher = roster.teachers[i];
    const cleanName = sanitizePlainText(teacher.name);
    if (!cleanName) {
      return {
        valid: false,
        error: `${prefix}Pair #${i + 1}: enter a teacher name before publishing.`,
      };
    }

    const teacherUrlCheck = validateCustomImageUrl(teacher.photoUrl);
    if (!teacherUrlCheck.valid || !teacherUrlCheck.sanitized) {
      return {
        valid: false,
        error: `${prefix}${cleanName}: upload a teacher photo or paste an https:// image URL before publishing.`,
      };
    }

    const pairedTree = treeById.get(teacher.assignedTreeId);
    if (!pairedTree) {
      return {
        valid: false,
        error: `${prefix}${cleanName}: assign a Christmas tree before publishing.`,
      };
    }

    const cleanLabel = sanitizePlainText(pairedTree.label);
    if (!cleanLabel) {
      return {
        valid: false,
        error: `${prefix}Pair #${i + 1}: enter a Christmas tree label before publishing.`,
      };
    }

    const treeUrlCheck = validateCustomImageUrl(pairedTree.photoUrl);
    if (!treeUrlCheck.valid || !treeUrlCheck.sanitized) {
      return {
        valid: false,
        error: `${prefix}${cleanName} (${cleanLabel}): upload a tree photo or paste an https:// image URL before publishing.`,
      };
    }
  }

  return { valid: true };
}

export function validateMultiRoundForPublish(
  config: MultiRoundGameConfig,
): { valid: boolean; error?: string } {
  const r2Check = validateRosterForPublish(config.rounds.round2, 'Round 2');
  if (!r2Check.valid) return r2Check;

  const r1Check = validateRosterForPublish(config.rounds.round1, 'Round 1');
  if (!r1Check.valid) return r1Check;

  return { valid: true };
}

function buildResolvedRosterForPublish(params: {
  roster: RosterConfig;
  edition?: GameEditionId;
  editionPrefix: string;
  shortTimestamp: string;
  bundledImagesByFilename?: Record<string, string>;
  uploadsByKey: Map<string, PendingUploadBlob>;
  usedPublishedPaths: Set<string>;
  uploads: PendingUploadBlob[];
}): RosterConfig {
  const {
    roster,
    edition,
    editionPrefix,
    shortTimestamp,
    bundledImagesByFilename,
    uploadsByKey,
    usedPublishedPaths,
    uploads,
  } = params;

  const teacherByTreeId = new Map<string, TeacherEntry>();
  for (const teacher of roster.teachers) {
    if (teacher.assignedTreeId) {
      teacherByTreeId.set(teacher.assignedTreeId, teacher);
    }
  }

  const resolveForPublish = (
    rawUrl: string,
    kind: 'portrait' | 'tree' | 'logo',
    nameHint: string,
  ): string => {
    const trimmed = rawUrl.trim();
    const dataMatch = DATA_URL_EXTRACT_RE.exec(trimmed);
    if (dataMatch) {
      const subtype = dataMatch[1];
      const base64Content = dataMatch[2];
      const hash = fnv1aHex(base64Content);
      const dedupeKey = `${editionPrefix}:${hash}`;
      const existing = uploadsByKey.get(dedupeKey);
      if (existing) {
        return existing.publishedPath;
      }

      const ext = extFromMimeSubtype(subtype);

      let publishedPath: string;
      let repoPath: string;

      if (edition) {
        const baseCandidate = buildSafeUploadAssetPaths({
          edition,
          teacherNameOrSlug: nameHint,
          kind,
          shortTimestamp,
          ext,
        });
        if (!usedPublishedPaths.has(baseCandidate.publishedPath)) {
          publishedPath = baseCandidate.publishedPath;
          repoPath = baseCandidate.repoPath;
        } else {
          const uniqueCandidate = buildSafeUploadAssetPaths({
            edition,
            teacherNameOrSlug: nameHint,
            kind,
            shortTimestamp,
            ext,
            uniqueSuffix: hash.slice(0, 4),
          });
          publishedPath = uniqueCandidate.publishedPath;
          repoPath = uniqueCandidate.repoPath;
        }
      } else {
        const legacyKindPrefix = kind === 'portrait' ? 'teacher' : kind;
        const slug = slugifySegment(nameHint, legacyKindPrefix);
        publishedPath = `uploads/${legacyKindPrefix}-${slug}-${hash}.${ext}`;
        repoPath = `public/${publishedPath}`;
      }

      usedPublishedPaths.add(publishedPath);
      const blobEntry: PendingUploadBlob = {
        repoPath,
        publishedPath,
        base64Content,
      };
      uploadsByKey.set(dedupeKey, blobEntry);
      uploads.push(blobEntry);
      return publishedPath;
    }

    return toPublishedAssetPath(trimmed, bundledImagesByFilename);
  };

  const publishedTrees: TreeEntry[] = roster.trees.map((tr, idx) => {
    const pairedTeacher = edition ? teacherByTreeId.get(tr.id) : undefined;
    const treeSlugHint = pairedTeacher?.name || tr.label || `tree-${idx + 1}`;
    return {
      id: tr.id,
      label: sanitizePlainText(tr.label) || `Tree ${idx + 1}`,
      photoUrl: resolveForPublish(tr.photoUrl, 'tree', treeSlugHint),
    };
  });

  const publishedTeachers: TeacherEntry[] = roster.teachers.map((t, idx) => ({
    id: t.id,
    name: sanitizePlainText(t.name) || `Teacher ${idx + 1}`,
    photoUrl: resolveForPublish(
      t.photoUrl,
      'portrait',
      t.name || `teacher-${idx + 1}`,
    ),
    assignedTreeId: t.assignedTreeId,
    ...(sanitizePlainText(t.funFact || '')
      ? { funFact: sanitizePlainText(t.funFact || '') }
      : {}),
  }));

  const badgePath =
    resolveForPublish(
      roster.badgeLogoUrl || 'ceroc-logo.png',
      'logo',
      'ceroc-logo',
    ) || 'ceroc-logo.png';

  const seasonTitle =
    sanitizePlainText(roster.seasonTitle || '') || 'Ceroc Christmas Party Game';

  return {
    teachers: publishedTeachers,
    trees: publishedTrees,
    badgeLogoUrl: badgePath,
    seasonTitle,
  };
}

function serializePairsForPublishedRound(roster: RosterConfig) {
  const treeById = new Map(roster.trees.map((tr) => [tr.id, tr]));
  return roster.teachers.map((teacher, idx) => {
    const tree = treeById.get(teacher.assignedTreeId);
    return {
      id: teacher.id,
      teacherId: teacher.id,
      teacherName: teacher.name,
      teacherPhotoUrl: teacher.photoUrl,
      treeId: tree?.id || teacher.assignedTreeId,
      treeLabel: tree?.label || `Tree ${idx + 1}`,
      treePhotoUrl: tree?.photoUrl || '',
      ...(teacher.funFact ? { funFact: teacher.funFact } : {}),
    };
  });
}

export function preparePublishPayload(
  roster: RosterConfig,
  bundledImagesByFilename?: Record<string, string>,
  ogBannerDataUrl?: string,
): PublishPayloadPlan {
  const uploadsByKey = new Map<string, PendingUploadBlob>();
  const usedPublishedPaths = new Set<string>();
  const uploads: PendingUploadBlob[] = [];

  const publishedRoster = buildResolvedRosterForPublish({
    roster,
    editionPrefix: '',
    shortTimestamp: '',
    bundledImagesByFilename,
    uploadsByKey,
    usedPublishedPaths,
    uploads,
  });

  const publishedDataJson = `${JSON.stringify(
    {
      version: 1,
      seasonTitle: publishedRoster.seasonTitle || 'Ceroc Christmas Party Game',
      badgeLogoUrl: publishedRoster.badgeLogoUrl,
      trees: publishedRoster.trees,
      teachers: publishedRoster.teachers,
    },
    null,
    2,
  )}\n`;

  let ogBannerUpload: PendingUploadBlob | undefined;
  if (ogBannerDataUrl) {
    const match = DATA_URL_EXTRACT_RE.exec(ogBannerDataUrl.trim());
    if (match) {
      ogBannerUpload = {
        repoPath: OG_LIVE_REPO_PATH,
        publishedPath: OG_LIVE_FILENAME,
        base64Content: match[2],
      };
    }
  }

  return {
    uploads,
    publishedDataJson,
    publishedRoster,
    ogBannerUpload,
  };
}

export function prepareMultiRoundPublishPayload(
  config: MultiRoundGameConfig,
  bundledImagesByFilename?: Record<string, string>,
  ogBannerDataUrl?: string,
  publishTimestamp: number = Date.now(),
): MultiRoundPublishPayloadPlan {
  const uploadsByKey = new Map<string, PendingUploadBlob>();
  const usedPublishedPaths = new Set<string>();
  const uploads: PendingUploadBlob[] = [];
  const shortTimestamp = formatShortTimestamp(publishTimestamp);

  const sharedSeasonTitle =
    sanitizePlainText(config.seasonTitle || '') || 'Ceroc Christmas Party Game';

  const publishedRound1 = buildResolvedRosterForPublish({
    roster: {
      ...config.rounds.round1,
      badgeLogoUrl: config.badgeLogoUrl || config.rounds.round1.badgeLogoUrl,
      seasonTitle: sharedSeasonTitle,
    },
    edition: 'round1',
    editionPrefix: 'r1',
    shortTimestamp,
    bundledImagesByFilename,
    uploadsByKey,
    usedPublishedPaths,
    uploads,
  });

  const publishedRound2 = buildResolvedRosterForPublish({
    roster: {
      ...config.rounds.round2,
      badgeLogoUrl: config.badgeLogoUrl || config.rounds.round2.badgeLogoUrl,
      seasonTitle: sharedSeasonTitle,
    },
    edition: 'round2',
    editionPrefix: 'r2',
    shortTimestamp,
    bundledImagesByFilename,
    uploadsByKey,
    usedPublishedPaths,
    uploads,
  });

  const sharedBadgePath =
    publishedRound2.badgeLogoUrl ||
    publishedRound1.badgeLogoUrl ||
    toPublishedAssetPath(DEFAULT_BADGE_LOGO_URL, bundledImagesByFilename) ||
    'ceroc-logo.png';

  const publishedConfig: MultiRoundGameConfig = {
    defaultRound: config.defaultRound === 'round1' ? 'round1' : 'round2',
    seasonTitle: sharedSeasonTitle,
    badgeLogoUrl: sharedBadgePath,
    rounds: {
      round1: { ...publishedRound1, badgeLogoUrl: sharedBadgePath, seasonTitle: sharedSeasonTitle },
      round2: { ...publishedRound2, badgeLogoUrl: sharedBadgePath, seasonTitle: sharedSeasonTitle },
    },
  };

  const publishedDataJson = `${JSON.stringify(
    {
      version: 2,
      defaultRound: publishedConfig.defaultRound,
      seasonTitle: publishedConfig.seasonTitle,
      badgeLogoUrl: publishedConfig.badgeLogoUrl,
      rounds: {
        round1: serializePairsForPublishedRound(publishedConfig.rounds.round1),
        round2: serializePairsForPublishedRound(publishedConfig.rounds.round2),
      },
    },
    null,
    2,
  )}\n`;

  let ogBannerUpload: PendingUploadBlob | undefined;
  if (ogBannerDataUrl) {
    const match = DATA_URL_EXTRACT_RE.exec(ogBannerDataUrl.trim());
    if (match) {
      ogBannerUpload = {
        repoPath: OG_LIVE_REPO_PATH,
        publishedPath: OG_LIVE_FILENAME,
        base64Content: match[2],
      };
    }
  }

  return {
    uploads,
    publishedDataJson,
    publishedConfig,
    ogBannerUpload,
  };
}

function mapGitHubErrorMessage(
  status: number,
  repoFullName: string,
  fallbackMessage?: string,
): string {
  if (status === 401) {
    return 'GitHub token was rejected or expired. Check your Fine-Grained Personal Access Token and try again.';
  }
  if (status === 403 || status === 404) {
    return `GitHub denied access to ${repoFullName}. Ensure your Fine-Grained Token grants "Contents: Read and write" on this exact repository.`;
  }
  if (status === 429) {
    return 'GitHub temporarily rate-limited uploads. Wait 20 seconds and click Publish Live to Site again.';
  }
  if (status === 409 || status === 422) {
    return 'GitHub branch main was updated while publishing. Please wait a moment and click Publish Live to Site again.';
  }
  return fallbackMessage || `GitHub API error (HTTP ${status}).`;
}

async function githubRequest<T>(
  fetchFn: typeof fetch,
  repoTarget: GitHubRepoTarget,
  path: string,
  token: string,
  init: RequestInit = {},
): Promise<T> {
  const response = await fetchFn(`${repoTarget.apiBase}${path}`, {
    ...init,
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${token}`,
      'X-GitHub-Api-Version': '2022-11-28',
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      ...(init.headers || {}),
    },
  });

  if (!response.ok) {
    let apiDetail = '';
    try {
      const errBody = (await response.json()) as { message?: string };
      if (errBody?.message) {
        apiDetail = errBody.message;
      }
    } catch {
      // ignore non-JSON error body
    }
    throw new Error(
      mapGitHubErrorMessage(response.status, repoTarget.fullName, apiDetail),
    );
  }

  return (await response.json()) as T;
}

/**
 * Executes async tasks with strictly bounded concurrency so GitHub API rate
 * limits are respected while keeping multi-image bulk uploads crisp and fast.
 */
async function runWithBoundedConcurrency<T, R>(
  items: T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let nextIndex = 0;
  const workerCount = Math.max(1, Math.min(concurrency, items.length));

  const runners = Array.from({ length: workerCount }, async () => {
    while (nextIndex < items.length) {
      const current = nextIndex;
      nextIndex += 1;
      results[current] = await worker(items[current], current);
    }
  });

  await Promise.all(runners);
  return results;
}

async function commitPublishPlanToGitHub(params: {
  uploads: PendingUploadBlob[];
  publishedDataJson: string;
  ogBannerUpload?: PendingUploadBlob;
  commitMessage: string;
  pairCount: number;
  round1Count?: number;
  round2Count?: number;
  defaultRound?: GameEditionId;
  token: string;
  publishTimestamp: number;
  repoTarget: GitHubRepoTarget;
  onProgress?: (stepMessage: string) => void;
  onProgressUpdate?: (update: PublishProgressUpdate) => void;
  fetchFn: typeof fetch;
}): Promise<PublishResult> {
  const {
    uploads,
    publishedDataJson,
    ogBannerUpload,
    commitMessage,
    pairCount,
    round1Count,
    round2Count,
    defaultRound,
    token: cleanToken,
    publishTimestamp,
    repoTarget,
    onProgress,
    onProgressUpdate,
    fetchFn,
  } = params;

  const totalUnits = Math.max(3, uploads.length + (ogBannerUpload ? 3 : 2));
  const emitProgress = (
    phase: PublishProgressUpdate['phase'],
    stepMessage: string,
    completedUnits: number,
  ) => {
    onProgress?.(stepMessage);
    const bounded = Math.min(totalUnits, Math.max(0, completedUnits));
    onProgressUpdate?.({
      phase,
      stepMessage,
      completed: bounded,
      total: totalUnits,
      percent: Math.round((bounded / totalUnits) * 100),
    });
  };

  emitProgress(
    'connecting',
    `Reading ${repoTarget.fullName} (${repoTarget.branch}) HEAD commit…`,
    0,
  );
  const refData = await githubRequest<{ object: { sha: string } }>(
    fetchFn,
    repoTarget,
    `/git/ref/heads/${repoTarget.branch}`,
    cleanToken,
  );
  const headCommitSha = refData.object.sha;

  const commitData = await githubRequest<{ tree: { sha: string } }>(
    fetchFn,
    repoTarget,
    `/git/commits/${headCommitSha}`,
    cleanToken,
  );
  const baseTreeSha = commitData.tree.sha;

  const treeEntries: Array<{
    path: string;
    mode: '100644';
    type: 'blob';
    sha: string;
  }> = [];

  if (uploads.length > 0) {
    let completedUploads = 0;
    emitProgress(
      'blobs',
      `Uploading ${uploads.length} optimized photos to GitHub…`,
      1,
    );

    const blobEntries = await runWithBoundedConcurrency(
      uploads,
      MAX_CONCURRENT_BLOB_UPLOADS,
      async (upload) => {
        const blob = await githubRequest<{ sha: string }>(
          fetchFn,
          repoTarget,
          '/git/blobs',
          cleanToken,
          {
            method: 'POST',
            body: JSON.stringify({
              content: upload.base64Content,
              encoding: 'base64',
            }),
          },
        );
        completedUploads += 1;
        emitProgress(
          'blobs',
          `Uploading image ${completedUploads} of ${uploads.length} to GitHub…`,
          1 + completedUploads,
        );
        return {
          path: upload.repoPath,
          mode: '100644' as const,
          type: 'blob' as const,
          sha: blob.sha,
        };
      },
    );

    treeEntries.push(...blobEntries);
  }

  let ogImageUpdated = false;
  if (ogBannerUpload) {
    emitProgress(
      'blobs',
      'Uploading live 1200x630 social preview banner…',
      1 + uploads.length,
    );
    const ogBlob = await githubRequest<{ sha: string }>(
      fetchFn,
      repoTarget,
      '/git/blobs',
      cleanToken,
      {
        method: 'POST',
        body: JSON.stringify({
          content: ogBannerUpload.base64Content,
          encoding: 'base64',
        }),
      },
    );
    treeEntries.push({
      path: ogBannerUpload.repoPath,
      mode: '100644',
      type: 'blob',
      sha: ogBlob.sha,
    });

    const indexFile = await githubRequest<{ content?: string; encoding?: string }>(
      fetchFn,
      repoTarget,
      `/contents/${INDEX_HTML_PATH}?ref=${encodeURIComponent(headCommitSha)}`,
      cleanToken,
    );
    if (indexFile.content) {
      const currentHtml = decodeBase64Utf8(indexFile.content);
      const updatedHtml = updateIndexHtmlOgTags(
        currentHtml,
        publishTimestamp,
        repoTarget.publicBaseUrl,
      );
      const indexBlob = await githubRequest<{ sha: string }>(
        fetchFn,
        repoTarget,
        '/git/blobs',
        cleanToken,
        {
          method: 'POST',
          body: JSON.stringify({
            content: updatedHtml,
            encoding: 'utf-8',
          }),
        },
      );
      treeEntries.push({
        path: INDEX_HTML_PATH,
        mode: '100644',
        type: 'blob',
        sha: indexBlob.sha,
      });
      ogImageUpdated = true;
    }
  }

  emitProgress(
    'committing',
    'Committing Round 1 & Round 2 roster…',
    totalUnits - 1,
  );
  const jsonBlob = await githubRequest<{ sha: string }>(
    fetchFn,
    repoTarget,
    '/git/blobs',
    cleanToken,
    {
      method: 'POST',
      body: JSON.stringify({
        content: publishedDataJson,
        encoding: 'utf-8',
      }),
    },
  );
  treeEntries.push({
    path: PUBLISHED_DATA_PATH,
    mode: '100644',
    type: 'blob',
    sha: jsonBlob.sha,
  });

  const newTree = await githubRequest<{ sha: string }>(
    fetchFn,
    repoTarget,
    '/git/trees',
    cleanToken,
    {
      method: 'POST',
      body: JSON.stringify({
        base_tree: baseTreeSha,
        tree: treeEntries,
      }),
    },
  );

  const newCommit = await githubRequest<{ sha: string; html_url?: string }>(
    fetchFn,
    repoTarget,
    '/git/commits',
    cleanToken,
    {
      method: 'POST',
      body: JSON.stringify({
        message: commitMessage,
        tree: newTree.sha,
        parents: [headCommitSha],
      }),
    },
  );

  await githubRequest<{ object: { sha: string } }>(
    fetchFn,
    repoTarget,
    `/git/refs/heads/${repoTarget.branch}`,
    cleanToken,
    {
      method: 'PATCH',
      body: JSON.stringify({
        sha: newCommit.sha,
      }),
    },
  );

  emitProgress('done', 'Published live in 1 commit!', totalUnits);

  return {
    commitSha: newCommit.sha,
    commitUrl:
      newCommit.html_url ||
      `https://github.com/${repoTarget.fullName}/commit/${newCommit.sha}`,
    uploadedFilesCount: uploads.length,
    pairCount,
    round1Count,
    round2Count,
    defaultRound,
    ogImageUpdated,
    repoFullName: repoTarget.fullName,
    actionsUrl: repoTarget.actionsUrl,
  };
}

export async function publishMultiRoundToGitHub(params: {
  config: MultiRoundGameConfig;
  token: string;
  bundledImagesByFilename?: Record<string, string>;
  ogBannerDataUrl?: string;
  publishTimestamp?: number;
  repoTarget?: GitHubRepoTarget;
  onProgress?: (stepMessage: string) => void;
  onProgressUpdate?: (update: PublishProgressUpdate) => void;
  fetchFn?: typeof fetch;
}): Promise<PublishResult> {
  const {
    config,
    token,
    bundledImagesByFilename,
    ogBannerDataUrl,
    publishTimestamp = Date.now(),
    repoTarget = detectGitHubRepoTarget(),
    onProgress,
    onProgressUpdate,
    fetchFn = fetch,
  } = params;

  const cleanToken = token.trim();
  if (!cleanToken) {
    throw new Error('Enter your GitHub Fine-Grained Personal Access Token first.');
  }

  onProgress?.('Validating Round 2 and Round 1 lineups…');
  onProgressUpdate?.({
    phase: 'validating',
    stepMessage: 'Validating Round 2 and Round 1 lineups…',
    completed: 0,
    total: 1,
    percent: 4,
  });

  const check = validateMultiRoundForPublish(config);
  if (!check.valid) {
    throw new Error(
      check.error || 'Please complete all teacher and tree fields before publishing.',
    );
  }

  const plan = prepareMultiRoundPublishPayload(
    config,
    bundledImagesByFilename,
    ogBannerDataUrl,
    publishTimestamp,
  );

  const r1Count = plan.publishedConfig.rounds.round1.teachers.length;
  const r2Count = plan.publishedConfig.rounds.round2.teachers.length;

  return commitPublishPlanToGitHub({
    uploads: plan.uploads,
    publishedDataJson: plan.publishedDataJson,
    ogBannerUpload: plan.ogBannerUpload,
    commitMessage: `Publish Ceroc lineup (Round 2: ${r2Count} pairs, Round 1: ${r1Count} pairs)`,
    pairCount: r1Count + r2Count,
    round1Count: r1Count,
    round2Count: r2Count,
    defaultRound: plan.publishedConfig.defaultRound,
    token: cleanToken,
    publishTimestamp,
    repoTarget,
    onProgress,
    onProgressUpdate,
    fetchFn,
  });
}

export async function publishRosterToGitHub(params: {
  roster: RosterConfig;
  token: string;
  bundledImagesByFilename?: Record<string, string>;
  ogBannerDataUrl?: string;
  publishTimestamp?: number;
  repoTarget?: GitHubRepoTarget;
  onProgress?: (stepMessage: string) => void;
  onProgressUpdate?: (update: PublishProgressUpdate) => void;
  fetchFn?: typeof fetch;
}): Promise<PublishResult> {
  const {
    roster,
    token,
    bundledImagesByFilename,
    ogBannerDataUrl,
    publishTimestamp = Date.now(),
    repoTarget = detectGitHubRepoTarget(),
    onProgress,
    onProgressUpdate,
    fetchFn = fetch,
  } = params;

  const cleanToken = token.trim();
  if (!cleanToken) {
    throw new Error('Enter your GitHub Fine-Grained Personal Access Token first.');
  }

  onProgress?.('Validating all teacher and tree pairs…');
  onProgressUpdate?.({
    phase: 'validating',
    stepMessage: 'Validating all teacher and tree pairs…',
    completed: 0,
    total: 1,
    percent: 4,
  });

  const check = validateRosterForPublish(roster);
  if (!check.valid) {
    throw new Error(check.error || 'Please complete all teacher and tree fields before publishing.');
  }

  const plan = preparePublishPayload(
    roster,
    bundledImagesByFilename,
    ogBannerDataUrl,
  );

  return commitPublishPlanToGitHub({
    uploads: plan.uploads,
    publishedDataJson: plan.publishedDataJson,
    ogBannerUpload: plan.ogBannerUpload,
    commitMessage: `Publish live Ceroc lineup (${roster.teachers.length} pairs)`,
    pairCount: roster.teachers.length,
    token: cleanToken,
    publishTimestamp,
    repoTarget,
    onProgress,
    onProgressUpdate,
    fetchFn,
  });
}
