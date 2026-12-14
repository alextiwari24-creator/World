# TerraDrop — 3D Street View World Arena

Interactive 3D open-world Street View & vehicle driving arena featuring Indian bikes, F1 racer, stunt ramps, Firebase cloud saves/leaderboard, real Google Street View, and OpenStreetMap 3D street reconstruction.

## Deploying on GitHub Pages

1. Push this repository to GitHub (`main` or `master` branch).
2. Open your repository **Settings → Pages** and set **Source** to **GitHub Actions**.
   - The included `.github/workflows/deploy.yml` workflow builds `dist/` with Vite and publishes it automatically.
3. **(Optional) Real Google Street View & 3D City on GitHub Pages**:
   - Go to **Settings → Secrets and variables → Actions → New repository secret** and add `VITE_GOOGLE_MAPS_API_KEY`.
   - If omitted, the app still runs fully using OpenStreetMap real roads, buildings, and Nominatim location search.
4. **(Optional) Google Sign-In on GitHub Pages**:
   - In **Firebase Console → Authentication → Settings → Authorized domains**, add `<your-username>.github.io`.

## Running Locally from GitHub

```bash
npm install
cp .env.example .env
# Add GEMINI_API_KEY and VITE_GOOGLE_MAPS_API_KEY in .env (optional)
npm run dev
```

Open `http://localhost:3000`.
