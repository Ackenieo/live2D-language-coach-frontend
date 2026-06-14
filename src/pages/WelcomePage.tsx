import { useNavigate } from 'react-router-dom';
import { TopNav } from '../components/TopNav.tsx';

const capabilityTags = ['Realtime coaching', 'Live transcript', 'Pronunciation feedback'];

export function WelcomePage() {
  const navigate = useNavigate();

  return (
    <main className="welcome-page">
      <TopNav />

      <section className="welcome-hero" aria-labelledby="welcome-title">
        <div className="welcome-copy">
          <p className="welcome-kicker">TalkTic · AI Speaking Coach</p>
          <h1 id="welcome-title">Speak calmly. Improve naturally.</h1>
          <p className="welcome-subtitle">
            A quiet, premium space for live English conversation practice.
            TalkTic keeps the interface restrained so the learner can focus on
            voice, rhythm, and confidence.
          </p>

          <div className="welcome-tags" aria-label="核心能力">
            {capabilityTags.map((tag) => (
              <span key={tag}>{tag}</span>
            ))}
          </div>
        </div>

        <div className="welcome-action">
          <button className="start-talk-link" type="button" onClick={() => navigate('/chat?start=1')}>
            <span>Start To Talk</span>
            <span className="start-talk-arrow" aria-hidden="true">→</span>
          </button>
        </div>
      </section>
    </main>
  );
}
