export type ForumCategoryKey = '' | 'guide' | 'discuss' | 'qa' | 'review' | 'fun';

export interface ForumPostSummary {
  id: number;
  title: string;
  summary: string;
  coverUrl: string;
  category: string;
  pinned: boolean;
  viewCount: number;
  commentCount: number;
  publishedAt: string;
  createdAt: string;
}

export interface ForumPostDetail extends ForumPostSummary {
  content: string;
  authorName: string;
  activityId: number | null;
}

export interface ForumPostPage {
  records: ForumPostSummary[];
  total: number;
  current: number;
  size: number;
}

export interface ForumComment {
  id: number;
  postId: number;
  parentId: number | null;
  userId: number | null;
  userNickname: string;
  content: string;
  createdAt: string;
  canDelete: boolean;
  children: ForumComment[];
}

export interface ForumVoteOption {
  key: string;
  label: string;
  count: number;
  percent: number;
}

export interface ForumVoteState {
  hasVote: boolean;
  question: string;
  totalVotes: number;
  myChoice: string | null;
  options: ForumVoteOption[];
}
