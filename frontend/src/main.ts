import { createApp } from 'vue'

import App from './App.vue'
import router from './router'
import './styles/global.css'
import * as localService from './api/local-service'
import * as photoWorkflow from './api/photo-workflow'

// 便于验收脚本在页面上下文里核对工作流事实（只读快照 + 与界面同一套服务动作）。
declare global {
  interface Window {
    __FIELD_SAMPLER__?: {
      localService: typeof localService
      photoWorkflow: typeof photoWorkflow
    }
  }
}

if (typeof window !== 'undefined') {
  window.__FIELD_SAMPLER__ = { localService, photoWorkflow }
}

const app = createApp(App)
app.use(router)
app.mount('#app')
