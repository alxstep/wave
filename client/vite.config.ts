import {defineConfig} from 'vite'
export default defineConfig({
 build:{rollupOptions:{output:{manualChunks(id){
 if(id.endsWith('/locales/ru.ts'))return 'locale-ru'; if(id.includes('/node_modules/')){
 if(id.includes('lightweight-charts')||id.includes('fancy-canvas'))return 'charts'
 if(id.includes('react-dom')||id.includes('/react/')||id.includes('/scheduler/'))return 'react'
 return 'vendor'
 }
 }}}}
})
