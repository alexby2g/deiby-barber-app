import { defineConfig } from 'vite';
export default defineConfig({base:'./',server:{host:'127.0.0.1',proxy:{'/api':{target:'https://deiby-barber-app.onrender.com',changeOrigin:true,secure:true},'/health':{target:'https://deiby-barber-app.onrender.com',changeOrigin:true,secure:true}}},build:{target:'es2022'}});
