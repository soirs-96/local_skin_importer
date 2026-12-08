<template>
  <div class="forum-view">
    <div class="page-head">
      <span class="hx-diamond" />
      <span class="page-title">攻略资讯</span>
      <span class="page-hint">峡谷皮肤周报 · 每日一乐 · 玩法解读与答疑</span>
      <el-button size="small" :loading="listLoading" @click="reloadPosts">刷新</el-button>
    </div>

    <div class="category-bar">
      <button
        v-for="cat in CATEGORIES"
        :key="cat.key"
        type="button"
        class="cat-pill"
        :class="{ 'is-active': activeCategory === cat.key }"
        @click="selectCategory(cat.key)"
      >
        {{ cat.label }}
      </button>
    </div>

    <div class="forum-body">
      <!-- 左栏：帖子列表 -->
      <section class="list-pane">
        <div v-if="listLoading && posts.length === 0" class="pane-empty">正在加载攻略...</div>
        <div v-else-if="listError && posts.length === 0" class="pane-empty is-error">
          {{ listError }}
        </div>
        <div v-else-if="posts.length === 0" class="pane-empty">该分类下暂无内容</div>

        <div v-else class="post-list">
          <article
            v-for="item in posts"
            :key="item.id"
            class="post-card"
            :class="{ 'is-selected': selectedId === item.id }"
            @click="openPost(item.id)"
          >
            <img v-if="item.coverUrl" :src="item.coverUrl" class="post-cover" alt="" />
            <div class="post-card-body">
              <div class="post-card-title-row">
                <span v-if="item.pinned" class="pin-tag">置顶</span>
                <span class="post-card-title">{{ item.title }}</span>
              </div>
              <p v-if="item.summary" class="post-card-summary">{{ item.summary }}</p>
              <div class="post-card-meta">
                <span class="cat-badge">{{ categoryLabel(item.category) }}</span>
                <template v-if="item.publishedAt || item.createdAt">
                  <span class="meta-dot">·</span>
                  <span>{{ formatDate(item.publishedAt || item.createdAt) }}</span>
                </template>
                <span v-if="item.commentCount > 0" class="meta-right">
                  {{ item.commentCount }} 评论
                </span>
              </div>
            </div>
          </article>

          <div v-if="hasMore" class="load-more-wrap">
            <el-button size="small" :loading="listLoading" @click="loadMore">加载更多</el-button>
          </div>
          <div v-else class="list-end">没有更多了</div>
        </div>
      </section>

      <!-- 右栏：文章阅读 + 投票 + 留言 -->
      <section class="detail-pane">
        <div v-if="detailLoading" class="pane-empty">正在加载正文...</div>
        <div v-else-if="!detail" class="pane-empty">在左侧选择一篇文章开始阅读</div>

        <div v-else class="article-scroll">
          <header class="article-header">
            <div class="article-tags">
              <span v-if="detail.pinned" class="pin-tag">置顶</span>
              <span class="cat-badge">{{ categoryLabel(detail.category) }}</span>
              <span class="article-author">{{ detail.authorName }}</span>
              <span class="meta-dot">·</span>
              <span class="article-time">{{ formatDate(detail.publishedAt || detail.createdAt) }}</span>
              <span v-if="detail.viewCount > 0" class="article-views">
                {{ detail.viewCount }} 阅读
              </span>
            </div>
            <h1 class="article-title">{{ detail.title }}</h1>
          </header>

          <img v-if="detail.coverUrl" :src="detail.coverUrl" class="article-cover" alt="" />

          <!-- eslint-disable-next-line vue/no-v-html -->
          <div class="article-content" v-html="renderedContent" />

          <!-- 投票模块 -->
          <div v-if="vote.hasVote" class="vote-box">
            <div class="vote-head">
              <span class="hx-diamond hx-diamond--blue" />
              <span class="vote-title">{{ vote.question || '参与投票' }}</span>
              <span class="vote-total">{{ vote.totalVotes }} 人已投</span>
            </div>
            <div class="vote-options">
              <button
                v-for="opt in vote.options"
                :key="opt.key"
                type="button"
                class="vote-opt"
                :class="{ 'is-chosen': vote.myChoice === opt.key }"
                :disabled="Boolean(vote.myChoice) || voting"
                @click="onVote(opt.key)"
              >
                <span class="vote-opt-bar" :style="{ width: `${opt.percent}%` }" />
                <span class="vote-opt-label">{{ opt.label }}</span>
                <span v-if="vote.myChoice" class="vote-opt-stat">
                  {{ opt.count }}票 ({{ opt.percent }}%)
                </span>
              </button>
            </div>
          </div>

          <!-- 评论区 -->
          <div class="comment-section">
            <div class="comment-head">
              <span class="hx-diamond" />
              <span class="comment-title">召唤师留言</span>
              <span class="comment-count">{{ comments.length }} 条</span>
            </div>

            <div class="comment-composer">
              <div v-if="replyTarget" class="reply-banner">
                <span>回复 @{{ replyTarget.userNickname }}</span>
                <button type="button" class="reply-cancel" @click="replyTarget = null">取消</button>
              </div>
              <div class="composer-row">
                <el-input
                  v-model="commentInput"
                  placeholder="说点什么吧（回车发送）"
                  maxlength="500"
                  @keyup.enter="submitComment"
                />
                <el-button
                  type="primary"
                  :loading="commentSubmitting"
                  :disabled="!commentInput.trim()"
                  @click="submitComment"
                >
                  发送
                </el-button>
              </div>
            </div>

            <div v-if="comments.length === 0" class="comment-empty">暂无留言，来抢沙发吧</div>
            <div v-else class="comment-list">
              <div v-for="c in comments" :key="c.id" class="comment-item">
                <div class="comment-meta">
                  <span class="comment-author">{{ c.userNickname }}</span>
                  <span class="comment-time">{{ formatDate(c.createdAt) }}</span>
                  <button type="button" class="comment-op" @click="replyTarget = c">回复</button>
                  <button
                    v-if="c.canDelete"
                    type="button"
                    class="comment-op is-danger"
                    @click="onDeleteComment(c.id)"
                  >
                    删除
                  </button>
                </div>
                <p class="comment-text">{{ c.content }}</p>

                <div v-if="c.children.length > 0" class="comment-children">
                  <div v-for="child in c.children" :key="child.id" class="comment-child">
                    <div class="comment-meta">
                      <span class="comment-author">{{ child.userNickname }}</span>
                      <span class="comment-time">{{ formatDate(child.createdAt) }}</span>
                      <button
                        v-if="child.canDelete"
                        type="button"
                        class="comment-op is-danger"
                        @click="onDeleteComment(child.id)"
                      >
                        删除
                      </button>
                    </div>
                    <p class="comment-text">{{ child.content }}</p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { ElMessage } from 'element-plus';
import { escapeHtml } from '../utils/markdown';
import type {
  ForumCategoryKey,
  ForumComment,
  ForumPostDetail,
  ForumPostSummary,
  ForumVoteState
} from '../../../preload/index';

const CATEGORIES: Array<{ key: ForumCategoryKey; label: string }> = [
  { key: '', label: '全部' },
  { key: 'guide', label: '攻略' },
  { key: 'discuss', label: '解读' },
  { key: 'qa', label: '答疑' },
  { key: 'review', label: '观察' },
  { key: 'fun', label: '一乐' }
];

const CATEGORY_LABEL: Record<string, string> = {
  guide: '攻略',
  discuss: '解读',
  qa: '答疑',
  review: '观察',
  fun: '一乐'
};

const activeCategory = ref<ForumCategoryKey>('');
const posts = ref<ForumPostSummary[]>([]);
const page = ref<number>(1);
const total = ref<number>(0);
const listLoading = ref<boolean>(false);
const listError = ref<string>('');

const selectedId = ref<number | null>(null);
const detail = ref<ForumPostDetail | null>(null);
const detailLoading = ref<boolean>(false);

const comments = ref<ForumComment[]>([]);
const commentInput = ref<string>('');
const commentSubmitting = ref<boolean>(false);
const replyTarget = ref<ForumComment | null>(null);

const vote = ref<ForumVoteState>({
  hasVote: false,
  question: '',
  totalVotes: 0,
  myChoice: null,
  options: []
});
const voting = ref<boolean>(false);

const hasMore = computed<boolean>(() => posts.value.length < total.value);

function categoryLabel(cat: string): string {
  return CATEGORY_LABEL[cat] || cat || '攻略';
}

function formatDate(raw: string): string {
  if (!raw) return '';
  return raw.slice(0, 16).replace('T', ' ');
}

/**
 * 富文本/纯文本双兼容安全渲染：
 * - 后端富文本帖子（如《峡谷皮肤周报》《每日一乐》）带 HTML 标签，去除 script/iframe/事件属性后渲染；
 * - 纯文本帖子按换行分段，并把 URL 高亮展示。
 */
function sanitizeContent(raw: string): string {
  if (!raw) return '';
  const hasHtml = /<(p|div|h[1-6]|ul|ol|li|br|img|strong|b|em|blockquote|table|hr)\b/i.test(raw);
  if (hasHtml) {
    return raw
      .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, '')
      .replace(/<iframe[\s\S]*?>[\s\S]*?<\/iframe>/gi, '')
      .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
      .replace(/javascript:/gi, '');
  }
  const escaped = escapeHtml(raw);
  const linked = escaped.replace(
    /(https?:\/\/[^\s<]+)/g,
    '<a href="$1" target="_blank" rel="noopener noreferrer">$1</a>'
  );
  return linked
    .split(/\r?\n/)
    .map((line) => (line.trim() ? `<p>${line}</p>` : '<br/>'))
    .join('');
}

const renderedContent = computed<string>(() => sanitizeContent(detail.value?.content || ''));

async function loadPosts(reset: boolean): Promise<void> {
  if (listLoading.value) return;
  listLoading.value = true;
  listError.value = '';
  const nextPage = reset ? 1 : page.value + 1;
  try {
    const res = await window.api.getForumPosts({
      page: nextPage,
      size: 20,
      category: activeCategory.value
    });
    page.value = res.current;
    total.value = res.total;
    posts.value = reset ? res.records : [...posts.value, ...res.records];
    if (reset && posts.value.length > 0 && !posts.value.some((p) => p.id === selectedId.value)) {
      void openPost(posts.value[0].id);
    } else if (reset && posts.value.length === 0) {
      selectedId.value = null;
      detail.value = null;
      comments.value = [];
    }
  } catch (e: unknown) {
    listError.value = e instanceof Error ? e.message : '加载失败';
  } finally {
    listLoading.value = false;
  }
}

function reloadPosts(): void {
  void loadPosts(true);
}

function loadMore(): void {
  void loadPosts(false);
}

function selectCategory(key: ForumCategoryKey): void {
  if (activeCategory.value === key) return;
  activeCategory.value = key;
  void loadPosts(true);
}

async function openPost(id: number): Promise<void> {
  selectedId.value = id;
  detailLoading.value = true;
  replyTarget.value = null;
  try {
    const [d, c, v] = await Promise.all([
      window.api.getForumPostDetail(id),
      window.api.getForumComments(id).catch(() => []),
      window.api.getForumVote(id).catch(() => ({
        hasVote: false,
        question: '',
        totalVotes: 0,
        myChoice: null,
        options: []
      }))
    ]);
    detail.value = d;
    comments.value = c;
    vote.value = v;
  } catch (e: unknown) {
    ElMessage.error(e instanceof Error ? e.message : '读取正文失败');
  } finally {
    detailLoading.value = false;
  }
}

async function onVote(optionKey: string): Promise<void> {
  if (!detail.value || voting.value) return;
  voting.value = true;
  try {
    vote.value = await window.api.submitForumVote(detail.value.id, optionKey);
    ElMessage.success('投票成功');
  } catch (e: unknown) {
    ElMessage.warning(e instanceof Error ? e.message : '投票失败');
  } finally {
    voting.value = false;
  }
}

async function submitComment(): Promise<void> {
  if (!detail.value || !commentInput.value.trim() || commentSubmitting.value) return;
  commentSubmitting.value = true;
  try {
    await window.api.createForumComment({
      postId: detail.value.id,
      content: commentInput.value.trim(),
      parentId: replyTarget.value?.id ?? null
    });
    commentInput.value = '';
    replyTarget.value = null;
    comments.value = await window.api.getForumComments(detail.value.id);
    ElMessage.success('留言成功');
  } catch (e: unknown) {
    ElMessage.error(e instanceof Error ? e.message : '发送失败');
  } finally {
    commentSubmitting.value = false;
  }
}

async function onDeleteComment(commentId: number): Promise<void> {
  if (!detail.value) return;
  try {
    await window.api.deleteForumComment(commentId);
    comments.value = await window.api.getForumComments(detail.value.id);
    ElMessage.success('已删除');
  } catch (e: unknown) {
    ElMessage.error(e instanceof Error ? e.message : '删除失败');
  }
}

onMounted(() => {
  void loadPosts(true);
});
</script>

<style scoped>
.forum-view {
  height: 100%;
  width: 100%;
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 16px 20px;
  overflow: hidden;
}

.page-head {
  display: flex;
  align-items: center;
  gap: 10px;
}

.page-title {
  font-size: 15px;
  color: var(--hx-gold);
  letter-spacing: 0.16em;
  text-transform: uppercase;
}

.page-hint {
  flex: 1;
  font-size: 12px;
  color: var(--hx-text-faint);
}

.category-bar {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.cat-pill {
  padding: 5px 14px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  border: 1px solid var(--hx-border, rgba(200, 170, 110, 0.25));
  background: transparent;
  color: var(--hx-muted, #9aa6be);
  transition: all 0.15s ease;
}

.cat-pill:hover {
  border-color: rgba(200, 170, 110, 0.6);
  color: var(--hx-gold-bright, #f0e6d2);
}

.cat-pill.is-active {
  background: rgba(200, 170, 110, 0.18);
  border-color: var(--hx-gold, #c8aa6e);
  color: var(--hx-gold-bright, #f5d375);
}

.forum-body {
  flex: 1;
  min-height: 0;
  display: flex;
  gap: 14px;
}

.list-pane {
  width: 340px;
  flex-shrink: 0;
  overflow-y: auto;
  padding-right: 4px;
}

.post-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.post-card {
  display: flex;
  gap: 10px;
  padding: 12px;
  border-radius: 8px;
  border: 1px solid var(--hx-border, rgba(200, 170, 110, 0.2));
  background: var(--hx-panel, rgba(14, 22, 33, 0.72));
  cursor: pointer;
  transition: border-color 0.15s ease, background 0.15s ease;
}

.post-card:hover {
  border-color: rgba(200, 170, 110, 0.55);
}

.post-card.is-selected {
  border-color: var(--hx-gold, #c8aa6e);
  background: rgba(200, 170, 110, 0.1);
}

.post-cover {
  width: 72px;
  height: 72px;
  border-radius: 6px;
  object-fit: cover;
  flex-shrink: 0;
}

.post-card-body {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.post-card-title-row {
  display: flex;
  align-items: center;
  gap: 6px;
}

.pin-tag {
  flex-shrink: 0;
  font-size: 10px;
  font-weight: 700;
  padding: 1px 6px;
  border-radius: 4px;
  background: rgba(239, 68, 68, 0.18);
  color: #f87171;
  border: 1px solid rgba(239, 68, 68, 0.4);
}

.post-card-title {
  font-size: 13px;
  font-weight: 700;
  color: var(--hx-text, #e8edf5);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.post-card-summary {
  margin: 0;
  font-size: 12px;
  color: var(--hx-muted, #8c96a8);
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  line-height: 1.45;
}

.post-card-meta {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 11px;
  color: var(--hx-muted, #7d879b);
}

.cat-badge {
  color: #38bdf8;
  font-weight: 600;
}

.meta-right {
  margin-left: auto;
}

.load-more-wrap,
.list-end {
  text-align: center;
  padding: 10px 0;
  font-size: 12px;
  color: var(--hx-muted, #6f7a8e);
}

.detail-pane {
  flex: 1;
  min-width: 0;
  border-radius: 10px;
  border: 1px solid var(--hx-border, rgba(200, 170, 110, 0.2));
  background: var(--hx-panel, rgba(12, 19, 29, 0.8));
  overflow-y: auto;
}

.pane-empty {
  padding: 60px 20px;
  text-align: center;
  font-size: 13px;
  color: var(--hx-muted, #8c96a8);
}

.pane-empty.is-error {
  color: #f87171;
}

.article-scroll {
  padding: 22px 26px 32px;
}

.article-header {
  padding-bottom: 14px;
  border-bottom: 1px solid var(--hx-border, rgba(200, 170, 110, 0.16));
}

.article-tags {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12px;
  color: var(--hx-muted, #8c96a8);
  margin-bottom: 10px;
}

.article-views {
  margin-left: auto;
}

.article-title {
  margin: 0;
  font-size: 20px;
  font-weight: 800;
  color: var(--hx-gold-bright, #f0e6d2);
  line-height: 1.4;
}

.article-cover {
  margin-top: 16px;
  width: 100%;
  max-height: 280px;
  object-fit: cover;
  border-radius: 8px;
}

.article-content {
  margin-top: 18px;
  font-size: 14px;
  line-height: 1.8;
  color: var(--hx-text, #dbe2ee);
  word-break: break-word;
}

.article-content :deep(img) {
  max-width: 100%;
  border-radius: 6px;
  margin: 10px 0;
}

.article-content :deep(h2),
.article-content :deep(h3),
.article-content :deep(h4) {
  color: var(--hx-gold-bright, #f5d375);
  margin: 16px 0 8px;
}

.article-content :deep(a) {
  color: #38bdf8;
  text-decoration: underline;
}

.vote-box {
  margin-top: 24px;
  padding: 16px;
  border-radius: 8px;
  border: 1px solid rgba(200, 170, 110, 0.3);
  background: rgba(200, 170, 110, 0.05);
}

.vote-head {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 12px;
}

.vote-title {
  font-size: 14px;
  font-weight: 700;
  color: var(--hx-gold-bright, #f0e6d2);
}

.vote-total {
  margin-left: auto;
  font-size: 12px;
  color: var(--hx-muted, #8c96a8);
}

.vote-options {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.vote-opt {
  position: relative;
  overflow: hidden;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 10px 14px;
  border-radius: 6px;
  border: 1px solid var(--hx-border, rgba(200, 170, 110, 0.25));
  background: rgba(255, 255, 255, 0.03);
  color: var(--hx-text, #e8edf5);
  font-size: 13px;
  cursor: pointer;
}

.vote-opt.is-chosen {
  border-color: var(--hx-gold, #c8aa6e);
}

.vote-opt-bar {
  position: absolute;
  left: 0;
  top: 0;
  bottom: 0;
  background: rgba(200, 170, 110, 0.16);
  pointer-events: none;
}

.vote-opt-label,
.vote-opt-stat {
  position: relative;
  z-index: 1;
}

.comment-section {
  margin-top: 28px;
  padding-top: 18px;
  border-top: 1px solid var(--hx-border, rgba(200, 170, 110, 0.16));
}

.comment-head {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 12px;
}

.comment-title {
  font-size: 14px;
  font-weight: 700;
  color: var(--hx-gold-bright, #f0e6d2);
}

.comment-count {
  font-size: 12px;
  color: var(--hx-muted, #8c96a8);
}

.comment-composer {
  margin-bottom: 16px;
}

.reply-banner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 6px;
  padding: 4px 10px;
  border-radius: 4px;
  background: rgba(56, 189, 248, 0.1);
  font-size: 12px;
  color: #38bdf8;
}

.reply-cancel {
  border: none;
  background: transparent;
  color: inherit;
  cursor: pointer;
  font-size: 12px;
}

.composer-row {
  display: flex;
  gap: 8px;
}

.comment-empty {
  padding: 20px 0;
  text-align: center;
  font-size: 12px;
  color: var(--hx-muted, #7d879b);
}

.comment-list {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.comment-item {
  padding: 10px 12px;
  border-radius: 6px;
  background: rgba(255, 255, 255, 0.025);
  border: 1px solid rgba(255, 255, 255, 0.05);
}

.comment-meta {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12px;
}

.comment-author {
  font-weight: 700;
  color: var(--hx-gold, #c8aa6e);
}

.comment-time {
  color: var(--hx-muted, #7d879b);
}

.comment-op {
  margin-left: auto;
  border: none;
  background: transparent;
  color: var(--hx-muted, #8c96a8);
  cursor: pointer;
  font-size: 12px;
}

.comment-op:hover {
  color: var(--hx-gold-bright, #f5d375);
}

.comment-op.is-danger:hover {
  color: #f87171;
}

.comment-text {
  margin: 6px 0 0;
  font-size: 13px;
  color: var(--hx-text, #dbe2ee);
  line-height: 1.6;
}

.comment-children {
  margin-top: 8px;
  padding-left: 14px;
  border-left: 2px solid rgba(200, 170, 110, 0.2);
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.comment-child {
  padding-top: 4px;
}
</style>
