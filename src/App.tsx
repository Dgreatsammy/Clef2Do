import ScorePreview from './components/ScoreView/ScorePreview.tsx'
import './App.css'

function App() {
  return (
    <div className="app">
      <header className="app__header">
        <h1>
          <span className="app__logo" aria-hidden="true">
            ♪
          </span>
          Solfa Studio
        </h1>
        <p className="app__tagline">Sol-fa practice for choir singers, one part at a time.</p>
      </header>

      <main className="app__main">
        <ScorePreview />

        <section className="import" aria-labelledby="import-title">
          <h2 id="import-title">Import MusicXML</h2>
          <div className="import__zone" aria-disabled="true">
            <span className="import__badge">Coming soon</span>
            <p>
              Importing your own MusicXML score is not available yet. Nothing
              can be uploaded or opened from here.
            </p>
            <button type="button" className="import__button" disabled aria-disabled="true">
              Choose file (unavailable)
            </button>
          </div>
        </section>
      </main>

      <footer className="app__footer">
        <p>Works in your browser. Designed for private, on-device score practice.</p>
      </footer>
    </div>
  )
}

export default App
