import { createApp } from 'vue';
import { createPinia } from 'pinia';
import { createRouter, createWebHistory } from 'vue-router';
import App from './App.vue';
import './style.css';

const router = createRouter({
  history: createWebHistory(),
  // Settings links like /settings#wallets scroll to that section (views render after data loads).
  scrollBehavior(to, from, saved) {
    if (saved) return saved; // back/forward
    if (to.path === from.path && !to.hash) return false; // query-only changes (Activity filters): stay put
    if (to.hash) return { el: to.hash, top: 72, behavior: 'smooth' };
    return { top: 0 };
  },
  routes: [
    { path: '/', name: 'dashboard', component: () => import('./views/DashboardView.vue'), meta: { title: 'Home' } },
    { path: '/transactions', name: 'transactions', component: () => import('./views/TransactionsView.vue'), meta: { title: 'Activity' } },
    { path: '/rules', name: 'rules', component: () => import('./views/AllocationRulesView.vue'), meta: { title: 'Payday' } },
    { path: '/settings', name: 'settings', component: () => import('./views/SettingsView.vue'), meta: { title: 'Settings' } },
    { path: '/:pathMatch(.*)*', redirect: '/' },
  ],
});
router.afterEach((to) => {
  document.title = `${to.meta.title ?? ''} · Salary Flow`;
});

createApp(App).use(createPinia()).use(router).mount('#app');
