import {defineConfig} from "vite"
import react from "@vitejs/plugin-react"
import tailwind from "@tailwindcss/vite"
export default defineConfig({build:{outDir:"../dist",emptyOutDir:true},plugins:[react(),tailwind()],server:{proxy:{"/api":"http://127.0.0.1:3000"}}})
