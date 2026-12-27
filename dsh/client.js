// DSH 设置侧边栏：Agent 垃圾清理大师。
window.__ModuleLoader__.load({
  id: 'agent-cache-cleaner-client',
  factory: () => {
    const exports = {};
    exports.apply = function (ctx) {
      const slots = ctx.get('slots');
      if (!slots) return;
      slots.inject('settings.section', () => slots.register({
        name: 'settings.section', id: 'agent-cache-cleaner', order: 30, label: 'Agent 缓存清理',
        locale: 'settings', inject: () => ({}),
      }, function AgentCacheCleanerSettings() {
        return null;
      }));
    };
    return exports;
  },
});
