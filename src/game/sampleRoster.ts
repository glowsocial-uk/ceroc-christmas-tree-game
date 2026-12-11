import teacher1Img from '../assets/images/teacher_1.jpg';
import teacher2Img from '../assets/images/teacher_2.jpg';
import teacher3Img from '../assets/images/teacher_3.jpg';
import teacher4Img from '../assets/images/teacher_4.jpg';
import teacher5Img from '../assets/images/teacher_5.jpg';
import teacher6Img from '../assets/images/teacher_6.jpg';
import tree1Img from '../assets/images/tree_1.jpg';
import tree2Img from '../assets/images/tree_2.jpg';
import tree3Img from '../assets/images/tree_3.jpg';
import tree4Img from '../assets/images/tree_4.jpg';
import tree5Img from '../assets/images/tree_5.jpg';
import tree6Img from '../assets/images/tree_6.jpg';
import publishedGameData from '../data/publishedGameData.json';
import { DEFAULT_BADGE_LOGO_URL } from '../utils/assetPaths';
import {
  buildMultiRoundConfigFromPublishedData,
  buildRosterFromPublishedData,
  buildRound2StarterRoster,
  type PublishedGameDataShape,
} from './matchLogic';
import {
  MultiRoundGameConfig,
  RosterConfig,
  TeacherEntry,
  TreeEntry,
} from './types';

export {
  DEFAULT_BADGE_LOGO_URL,
  buildMultiRoundConfigFromPublishedData,
  buildRosterFromPublishedData,
  buildRound2StarterRoster,
  type PublishedGameDataShape,
};

export const BUNDLED_IMAGES_BY_FILENAME: Record<string, string> = {
  'teacher_1.jpg': teacher1Img,
  'teacher_2.jpg': teacher2Img,
  'teacher_3.jpg': teacher3Img,
  'teacher_4.jpg': teacher4Img,
  'teacher_5.jpg': teacher5Img,
  'teacher_6.jpg': teacher6Img,
  'tree_1.jpg': tree1Img,
  'tree_2.jpg': tree2Img,
  'tree_3.jpg': tree3Img,
  'tree_4.jpg': tree4Img,
  'tree_5.jpg': tree5Img,
  'tree_6.jpg': tree6Img,
};

const initialConfig = buildMultiRoundConfigFromPublishedData(
  publishedGameData as PublishedGameDataShape,
  BUNDLED_IMAGES_BY_FILENAME,
);

const initialRoster = initialConfig.rounds[initialConfig.defaultRound];

export const SAMPLE_TREES: TreeEntry[] = initialRoster.trees;
export const SAMPLE_TEACHERS: TeacherEntry[] = initialRoster.teachers;

export function createDefaultRoster(): RosterConfig {
  return buildRosterFromPublishedData(
    publishedGameData as PublishedGameDataShape,
    BUNDLED_IMAGES_BY_FILENAME,
  );
}

export function createDefaultMultiRoundConfig(): MultiRoundGameConfig {
  return buildMultiRoundConfigFromPublishedData(
    publishedGameData as PublishedGameDataShape,
    BUNDLED_IMAGES_BY_FILENAME,
  );
}
