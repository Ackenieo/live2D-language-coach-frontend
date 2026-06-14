import { ArrowRight } from 'lucide-react';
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
          <button className="primary-pill" type="button" onClick={() => navigate('/chat')}>
            <span>开始对话</span>
            <ArrowRight size={20} aria-hidden="true" />
          </button>
        </div>
      </section>
    </main>
  );
}
