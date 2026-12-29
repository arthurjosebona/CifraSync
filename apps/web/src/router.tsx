import { lazy, Suspense, type ComponentType } from 'react';
import { createBrowserRouter } from 'react-router';

import { AppShell } from './components/AppShell';

function page(load: () => Promise<{ default: ComponentType }>) {
  const C = lazy(load);
  return (
    <Suspense fallback={<div className="p-8 text-muted">Carregando…</div>}>
      <C />
    </Suspense>
  );
}

export const router = createBrowserRouter([
  {
    element: <AppShell />,
    children: [
      { index: true, element: page(() => import('./routes/Biblioteca')) },
      { path: 'musicas/nova', element: page(() => import('./routes/Editor')) },
      { path: 'musicas/:id', element: page(() => import('./routes/Musica')) },
      { path: 'musicas/:id/editar', element: page(() => import('./routes/Editor')) },
      { path: 'importar', element: page(() => import('./routes/Importar')) },
      { path: 'repertorios', element: page(() => import('./routes/Repertorios')) },
      { path: 'repertorios/:id', element: page(() => import('./routes/Repertorio')) },
      { path: 'grupos', element: page(() => import('./routes/Grupos')) },
      { path: 'grupos/:id', element: page(() => import('./routes/Grupo')) },
      { path: 'canto', element: page(() => import('./routes/Canto')) },
      { path: 'canto/escuta', element: page(() => import('./routes/Escuta')) },
      { path: 'canto/visor', element: page(() => import('./routes/CantoVisor')) },
      { path: 'canto/tecnicas', element: page(() => import('./routes/CantoTecnicas')) },
      { path: 'canto/treino/comecar', element: page(() => import('./routes/TreinoComecar')) },
      { path: 'canto/treino/medidas/:passo', element: page(() => import('./routes/TreinoMedida')) },
      { path: 'canto/treino/progresso', element: page(() => import('./routes/TreinoProgresso')) },
      { path: 'canto/treino/ajuda', element: page(() => import('./routes/TreinoAjuda')) },
      { path: 'canto/treino/dupla', element: page(() => import('./routes/TreinoDupla')) },
      { path: 'canto/treino/perfil', element: page(() => import('./routes/TreinoPerfil')) },
      { path: 'canto/notas', element: page(() => import('./routes/CantoNotas')) },
      { path: 'dicionario', element: page(() => import('./routes/Dicionario')) },
      { path: 'configuracoes', element: page(() => import('./routes/Configuracoes')) },
      { path: 'entrar', element: page(() => import('./routes/Login')) },
      { path: 'admin', element: page(() => import('./routes/Admin')) },
      { path: '*', element: page(() => import('./routes/NaoEncontrado')) },
    ],
  },
  // página pública de downloads, para compartilhar com a banda
  { path: 'baixar', element: page(() => import('./routes/Baixar')) },
  // o palco fica fora do layout: tela cheia, sem navegação
  { path: 'palco/musica/:id', element: page(() => import('./routes/Palco')) },
  { path: 'palco/repertorio/:id', element: page(() => import('./routes/Palco')) },
  { path: 'partitura/:id', element: page(() => import('./routes/Partitura')) },
  { path: 'canto/escuta/treino', element: page(() => import('./routes/EscutaTreino')) },
  { path: 'canto/treino/sessao', element: page(() => import('./routes/TreinoSessao')) },
  { path: 'canto/treino/extra/:id', element: page(() => import('./routes/TreinoExtra')) },
  { path: 'canto/:id', element: page(() => import('./routes/CantoMusica')) },
  { path: 'partitura/:id/editar', element: page(() => import('./routes/PartituraEditor')) },
]);
