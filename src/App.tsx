import { useState } from 'react';
import type { SessionRecord } from './log/sessionLog';
import { loadSettings, saveSettings, type Settings } from './settings';
import { Session } from './ui/Session';
import { Setup } from './ui/Setup';
import { History, Summary } from './ui/Summary';

type Screen = { k: 'setup' } | { k: 'session'; s: Settings } | { k: 'summary'; rec: SessionRecord } | { k: 'history' };

export default function App() {
  const [screen, setScreen] = useState<Screen>({ k: 'setup' });
  switch (screen.k) {
    case 'setup':
      return (
        <Setup
          initial={loadSettings()}
          onHistory={() => setScreen({ k: 'history' })}
          onStart={(s) => {
            saveSettings(s);
            // Desbloquea el audio con el gesto del usuario (necesario en móviles)
            speechSynthesis?.speak(new SpeechSynthesisUtterance(''));
            setScreen({ k: 'session', s });
          }}
        />
      );
    case 'session':
      return <Session settings={screen.s} onEnd={(rec) => setScreen({ k: 'summary', rec })} />;
    case 'summary':
      return <Summary rec={screen.rec} onNew={() => setScreen({ k: 'setup' })} />;
    case 'history':
      return <History onBack={() => setScreen({ k: 'setup' })} onOpen={(rec) => setScreen({ k: 'summary', rec })} />;
  }
}
