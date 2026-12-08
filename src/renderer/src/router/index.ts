import { createRouter, createWebHashHistory, type RouteRecordRaw } from 'vue-router';
import { useAuthStore } from '../stores/auth';

const Login = () => import('../views/Login.vue');
const Sync = () => import('../views/Sync.vue');
const Match = () => import('../views/Match.vue');
const Players = () => import('../views/Players.vue');
const Tools = () => import('../views/Tools.vue');
const Lobby = () => import('../views/Lobby.vue');
const Forum = () => import('../views/Forum.vue');
const SettlementWindow = () => import('../views/SettlementWindow.vue');

const routes: RouteRecordRaw[] = [
  { path: '/', redirect: '/sync' },
  { path: '/login', name: 'login', component: Login },
  { path: '/sync', name: 'sync', component: Sync },
  { path: '/match', name: 'match', component: Match },
  { path: '/players', name: 'players', component: Players },
  { path: '/tools', name: 'tools', component: Tools },
  { path: '/lobby', name: 'lobby', component: Lobby },
  { path: '/forum', name: 'forum', component: Forum },
  {
    path: '/settlement',
    name: 'settlement',
    component: SettlementWindow,
    meta: { standalone: true, allowUnauthenticated: true }
  }
];

export const router = createRouter({
  history: createWebHashHistory(),
  routes
});

router.beforeEach(async (to) => {
  if (to.meta.allowUnauthenticated) return;
  const auth = useAuthStore();
  if (!auth.initialized) {
    await auth.refresh();
  }
  if (to.path !== '/login' && !auth.loggedIn) {
    return { path: '/login' };
  }
  if (to.path === '/login' && auth.loggedIn) {
    return { path: '/sync' };
  }
});
