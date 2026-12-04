import { createRouter, createWebHistory } from 'vue-router'

import Overview from '@/views/Overview.vue'
import WorkbenchView from '@/views/WorkbenchView.vue'
import PhotoWorkbenchView from '@/views/PhotoWorkbenchView.vue'
import GeoDescWorkbenchView from '@/views/GeoDescWorkbenchView.vue'

const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', name: 'overview', component: Overview },
    // 现场拍照与地质素描使用带照片组/验收凭据/采用台账的协同工作台。
    { path: '/photo', name: 'photo-workflow', component: PhotoWorkbenchView },
    { path: '/geo_desc', name: 'geo-desc-workflow', component: GeoDescWorkbenchView },
    { path: '/:moduleKey', name: 'module', component: WorkbenchView, props: true },
  ],
})

export default router
