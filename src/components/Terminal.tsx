'use client';

import '@xterm/xterm/css/xterm.css';
import React, { useCallback, useEffect, useState } from 'react';
import { useAuth } from '@/context/AuthContext';
import { useTerminal } from '@/context/TerminalContext';
import { getErrorMessage } from '@/lib/error-utils';
import { usePageVisibility } from '@/hooks/usePageVisibility';
import {
  buildWorkerQuickInstallCommand,
  buildWorkerRegistrationCommand,
  resolveWorkerDisplayName,
  resolveWorkerDownloadUrl,
  resolveWorkerHubDisplayUrl
} from '@/lib/terminal-runtime';
import { TerminalConnectionStatus, WorkerStatusValue } from '@/types/terminal';
import { PERSONAL_WORKSPACE_ID, WorkspaceType, type WorkspaceTypeId } from '@/types/workspace';
import { CheckCircle, AlertCircle, Loader2, Terminal as TerminalIcon, Copy, Key, Monitor, X, Settings, ChevronDown, ChevronUp } from 'lucide-react';

interface TerminalProps {
  nexusUrl: string;
  workspaceId?: string;
  workspaceName?: string;
  workspaceType?: WorkspaceTypeId;
  sessionId?: string;
}

function getWorkerToken(workspaceType: WorkspaceTypeId, workspaceId: string | undefined, userId: string): string {
  if (workspaceType === WorkspaceType.Personal || !workspaceId || workspaceId === PERSONAL_WORKSPACE_ID) {
    return `${PERSONAL_WORKSPACE_ID}:${userId}`;
  }
  return workspaceId;
}

const Terminal: React.FC<TerminalProps> = ({
    nexusUrl,
    workspaceId,
    workspaceName,
    workspaceType = WorkspaceType.Personal,
    sessionId
}) => {
  const [containerEl, setContainerEl] = useState<HTMLDivElement | null>(null);
  const [showInstallGuide, setShowInstallGuide] = useState(false);
    const isPageVisible = usePageVisibility();
  const { user } = useAuth();

  const {
    controller,
    sessions,
    status,
    hubConnected,
    errorMessage,
    initialize,
        activeSessionId,
    createSession,
    joinSession,
    selectSession,
    lostSessions,
    reconnectLostSession,
    dismissLostSession,
    getWorkerStatusForWorkspace
  } = useTerminal();

    // Only fall back to activeSessionId if this tab originally HAD a sessionId that became stale.
    // Tabs without sessionId (terminal-main) should NOT auto-attach to any session.
    const effectiveSessionId = sessionId
        ? (sessions.some(s => s.id === sessionId) ? sessionId : activeSessionId)
        : null;
    const sessionActive = effectiveSessionId ? sessions.some(s => s.id === effectiveSessionId) : false;

  const setContainerRef = useCallback((node: HTMLDivElement | null) => {
      setContainerEl(node);
  }, []);

  useEffect(() => {
      if (!controller && status !== TerminalConnectionStatus.Error && nexusUrl) {
          initialize(nexusUrl);
      }
  }, [controller, status, nexusUrl, initialize]);

  const isPersonalWorkspace = workspaceType === WorkspaceType.Personal || workspaceId === WorkspaceType.Personal || !workspaceId;
  const workerToken = user ? getWorkerToken(workspaceType, workspaceId, user.uid) : '';
  const workerDisplayName = resolveWorkerDisplayName({
    isPersonalWorkspace,
    workspaceName,
    userEmail: user?.email
  });
  const workerRegistrationCommand = buildWorkerRegistrationCommand({
    isPersonalWorkspace,
    workspaceId,
    userId: user?.uid,
    displayName: workerDisplayName
  });

  const workspaceWorkerStatus = getWorkerStatusForWorkspace?.(workerToken) || status;

  const lostSession = workerToken
      ? lostSessions.find(l => l.workspaceId === workerToken)
      : undefined;

  const lostSessionBanner = lostSession ? (
      <div className="absolute top-0 inset-x-0 z-20 px-4 py-3 bg-amber-950/95 backdrop-blur-md border-b border-amber-500/40 shadow-lg flex items-start gap-3 animate-in fade-in slide-in-from-top-2 duration-200">
          <AlertCircle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
          <div className="flex-1 min-w-0">
              <p className="text-amber-100 text-sm font-semibold">
                  Sesión perdida (el worker se reinició)
              </p>
              <p className="text-amber-300/80 text-xs mt-0.5">
                  Tus archivos en <code className="text-amber-200">/workspace</code> están a salvo. La terminal se reinició y perdió su estado.
              </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
              <button
                  onClick={() => reconnectLostSession(lostSession.sessionId)}
                  className="px-3 py-1.5 bg-amber-500 hover:bg-amber-400 text-amber-950 rounded-lg text-xs font-bold transition-colors"
              >
                  Reconectar
              </button>
              <button
                  onClick={() => dismissLostSession(lostSession.sessionId)}
                  aria-label="Descartar aviso"
                  className="p-1.5 text-amber-400/70 hover:text-amber-200 transition-colors"
              >
                  <X className="w-4 h-4" />
              </button>
          </div>
      </div>
  ) : null;

  useEffect(() => {
    if (!controller || !workerToken) return;

    controller.subscribeToWorkspace(workerToken);
    controller.checkWorkerStatus(workerToken);

    return () => {
      controller.unsubscribeFromWorkspace(workerToken);
    };
  }, [controller, workerToken]);

  useEffect(() => {
      if (!isPageVisible || !effectiveSessionId || !sessionActive || !containerEl || !controller) return;
      let mounted = false;

      const tryMount = () => {
          if (mounted) return;
          if (containerEl.offsetWidth > 0 && containerEl.offsetHeight > 0) {
              try {
                  controller.mountSession(effectiveSessionId, containerEl);
                  mounted = true;
              } catch (error) {
                  console.error('Error mounting terminal for session', sessionId, getErrorMessage(error));
              }
          }
      };

      tryMount();
      if (mounted) return;

      const fallbackTimeout = window.setTimeout(tryMount, 100);
      if (typeof ResizeObserver === 'undefined') {
          return () => window.clearTimeout(fallbackTimeout);
      }

      const observer = new ResizeObserver(() => {
          tryMount();
          if (mounted) {
              observer.disconnect();
          }
      });
      observer.observe(containerEl);

      return () => {
          observer.disconnect();
          window.clearTimeout(fallbackTimeout);
      };
        }, [effectiveSessionId, sessionActive, controller, containerEl, sessionId, isPageVisible]);

  useEffect(() => {
    if (!isPageVisible || !effectiveSessionId || !sessionActive || !controller) return;
    const handleResize = () => controller?.scheduleFitSession(effectiveSessionId);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [controller, effectiveSessionId, sessionActive, isPageVisible]);

  const handleCreateSession = () => {
      if (!createSession) return;
      createSession(workerToken, workspaceType, workspaceName);
  };

  const downloadUrl = resolveWorkerDownloadUrl(typeof window !== 'undefined' ? window.location.origin : undefined);
  const quickInstallCommand = buildWorkerQuickInstallCommand({
    downloadUrl,
    registrationCommand: workerRegistrationCommand
  });
  const hubDisplayUrl = resolveWorkerHubDisplayUrl(nexusUrl);

  if (!user) return <div className="h-full flex items-center justify-center text-slate-500">Log in required</div>;

  if (status === TerminalConnectionStatus.Checking) {
      return (
          <div className="h-full flex flex-col items-center justify-center text-slate-500 bg-slate-950">
              <Loader2 className="w-8 h-8 animate-spin mb-4 text-emerald-500/50" />
              <p className="text-sm font-medium">Conectando servicio...</p>
          </div>
      );
  }

  const showHubError = status === TerminalConnectionStatus.Error || (!hubConnected && status !== TerminalConnectionStatus.Offline);
  const workerOnline = workspaceWorkerStatus === WorkerStatusValue.Online;
  const workerOffline = workspaceWorkerStatus === WorkerStatusValue.Offline || workspaceWorkerStatus === WorkerStatusValue.Unknown;
  const workerPaused = workspaceWorkerStatus === WorkerStatusValue.Offline && !showHubError;

  if (effectiveSessionId && sessionActive) {
      return (
        <div className="h-full w-full flex flex-col bg-black relative overflow-hidden group">
            {lostSessionBanner}
            <div className="absolute top-4 right-4 z-10 flex gap-2 pointer-events-none opacity-40 group-hover:opacity-100 transition-opacity">
                <div className="flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase backdrop-blur-md border bg-emerald-500/10 border-emerald-500/20 text-emerald-400">
                    <div className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                    ONLINE
                </div>
                <div className="flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase backdrop-blur-md border bg-indigo-500/10 border-indigo-500/20 text-indigo-400">
                    <Monitor className="w-3 h-3" />
                    SESIÓN {effectiveSessionId.slice(-4)}
                </div>
            </div>
            <div
                ref={setContainerRef}
                className="flex-1 min-h-0 w-full bg-black"
                style={{ minHeight: '200px', minWidth: '300px' }}
            />
        </div>
      );
  }

  return (
    <div className="flex flex-col items-center justify-center h-full p-8 bg-slate-950 bg-[radial-gradient(ellipse_80%_80%_at_50%_-20%,rgba(16,185,129,0.15),rgba(2,6,23,1))] text-slate-200 overflow-y-auto relative">
        {lostSessionBanner}
        <div className="absolute inset-0 bg-[url('/noise.png')] opacity-10 mix-blend-overlay pointer-events-none" />
        <div className="max-w-2xl w-full bg-slate-900/60 backdrop-blur-xl border border-slate-800/80 rounded-2xl overflow-hidden shadow-[0_0_50px_-12px_rgba(0,0,0,0.5)] p-8 text-center space-y-6 relative z-10 transition-all">
            <div className="flex justify-center">
                <div className={`relative p-5 rounded-full border shadow-xl transition-all duration-500 ${
                    workerOnline ? 'bg-emerald-500/10 border-emerald-500/30 shadow-emerald-500/20' :
                    workerOffline ? 'bg-amber-500/10 border-amber-500/30 shadow-amber-500/20' :
                    'bg-red-500/10 border-red-500/30 shadow-red-500/20'
                }`}>
                    {workerOnline && <div className="absolute inset-0 rounded-full bg-emerald-400 blur-xl opacity-20 animate-pulse" />}
                    {workerOnline && <CheckCircle className="w-12 h-12 text-emerald-500" />}
                    {workerOffline && <AlertCircle className="w-12 h-12 text-amber-500" />}
                    {showHubError && <X className="w-12 h-12 text-red-500" />}
                </div>
            </div>

            <h2 className="text-2xl font-bold text-white">
                {workerOnline
                    ? 'Worker Conectado'
                    : showHubError
                        ? 'Error de Conexión'
                        : workerPaused
                            ? 'Terminal en pausa'
                            : 'Comprobando la terminal…'}
            </h2>

            {workerPaused && (
                <p className="text-amber-400/80 text-sm -mt-2">
                    Tus archivos están guardados.
                </p>
            )}

            {workerOnline ? (
                <div className="space-y-4">
                    <p className="text-slate-400">El servicio está listo. Puedes iniciar una nueva terminal.</p>
                    <button
                        onClick={handleCreateSession}
                        className="group/btn relative px-10 py-4 bg-gradient-to-r from-emerald-600 to-teal-500 hover:from-emerald-500 hover:to-teal-400 text-white rounded-xl font-bold text-base flex items-center gap-3 mx-auto transition-all shadow-xl shadow-emerald-900/40 hover:shadow-emerald-500/40 hover:scale-[1.02] active:scale-[0.98] ring-1 ring-emerald-500/50 hover:ring-emerald-400"
                    >
                        <span className="absolute inset-0 rounded-xl bg-emerald-400/20 animate-ping opacity-30 group-hover/btn:opacity-0 transition-opacity" />
                        <TerminalIcon className="w-6 h-6 drop-shadow-md" /> Iniciar Terminal
                    </button>
                    <p className="text-xs text-slate-400 mt-2">O selecciona una sesión existente en la barra lateral.</p>

                    {/* Show active sessions in this workspace for joining */}
                    {sessions.filter(s => s.workspaceId === workerToken).length > 0 && (
                        <div className="border-t border-slate-800 pt-4 mt-2">
                            <p className="text-xs text-slate-500 mb-2 flex items-center gap-1.5 justify-center">
                                <Monitor className="w-3.5 h-3.5" />
                                Sesiones activas en este espacio:
                            </p>
                            <div className="space-y-2 max-w-md mx-auto">
                                {sessions.filter(s => s.workspaceId === workerToken).map(sess => (
                                    <button
                                        key={sess.id}
                                        onClick={() => {
                                            joinSession(sess.id);
                                            selectSession(sess.id);
                                        }}
                                        className="w-full px-5 py-3 bg-indigo-500/10 backdrop-blur-sm border border-indigo-500/20 rounded-xl text-indigo-200 hover:bg-indigo-500/20 hover:border-indigo-500/40 flex items-center gap-3 text-sm transition-all hover:scale-[1.01]"
                                    >
                                        <TerminalIcon className="w-4 h-4 shrink-0 text-indigo-400" />
                                        <span className="truncate flex-1 text-left font-medium">{sess.name || `Sesión ${sess.id.slice(-4)}`}</span>
                                        <div className="w-2 h-2 rounded-full bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.8)] animate-pulse shrink-0" />
                                    </button>
                                ))}
                            </div>
                        </div>
                    )}

                    <div className="border-t border-slate-800 pt-4 mt-4">
                        <button
                            onClick={() => setShowInstallGuide(!showInstallGuide)}
                            className="flex items-center gap-2 text-xs text-slate-500 hover:text-slate-300 mx-auto transition-colors"
                        >
                            <Settings className="w-3.5 h-3.5" />
                            <span>Instalar worker en otra máquina</span>
                            {showInstallGuide ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                        </button>

                        {showInstallGuide && (
                            <div className="mt-4 space-y-4 text-slate-400 text-left animate-in fade-in slide-in-from-top-2 duration-200">
                                <div className="bg-slate-950/80 border border-slate-800 rounded-lg p-3 space-y-2">
                                    <div className="flex justify-between items-center text-xs font-mono">
                                        <span className="text-slate-400 font-bold flex items-center gap-2">
                                            <Key className="w-3 h-3" /> WORKER TOKEN
                                        </span>
                                        <button onClick={() => navigator.clipboard.writeText(workerToken)} className="flex items-center gap-1 text-slate-500 hover:text-emerald-400 transition-colors">
                                            <Copy className="w-3 h-3" /> <span className="text-[10px]">Copiar</span>
                                        </button>
                                    </div>
                                    <code className="block w-full bg-black rounded border border-slate-800 p-2 text-yellow-400 text-sm font-mono break-all select-all">
                                        {workerToken}
                                    </code>
                                    <p className="text-[10px] text-slate-500">
                                        {isPersonalWorkspace
                                            ? 'Token personal: sincroniza archivos de tu espacio personal'
                                            : `Token de workspace compartido: ${workspaceId}`}
                                    </p>
                                </div>

                                <div className="bg-black p-4 rounded font-mono text-xs border border-slate-800 overflow-x-auto space-y-2">
                                    <p className="text-slate-500 mb-1"># 1. Descargar e instalar el paquete</p>
                                    <p className="text-emerald-400 whitespace-nowrap mb-3">$ curl -fsSL {downloadUrl} -o edu-worker.deb && sudo apt install ./edu-worker.deb</p>

                                    <p className="text-slate-500 mb-1"># 2. Agregar worker para este workspace</p>
                                    <p className="text-emerald-400 whitespace-pre-wrap">
{`$ ${workerRegistrationCommand}`}
                                    </p>

                                    <p className="text-slate-500 mt-3 mb-1"># Comandos útiles</p>
                                    <p className="text-slate-400">$ sudo edu-worker-manager list           <span className="text-slate-600"># Ver todos los workers</span></p>
                                    <p className="text-slate-400">$ sudo edu-worker-manager status         <span className="text-slate-600"># Estado de cada worker</span></p>
                                    <p className="text-slate-400">$ sudo edu-worker-manager logs {workerToken.slice(0,8)}...  <span className="text-slate-600"># Ver logs</span></p>
                                    <p className="text-slate-400">$ sudo edu-worker-manager resync all      <span className="text-slate-600"># Forzar resync</span></p>
                                </div>

                                <p className="text-[10px] text-slate-600 text-center">
                                    El worker se conectará a: <code className="text-slate-500">{hubDisplayUrl}</code>
                                </p>
                            </div>
                        )}
                    </div>
                </div>
            ) : (
                <div className="space-y-4 text-slate-400 text-left max-h-[70vh] overflow-y-auto pr-2">
                    {showHubError ? (
                        <>
                            <p className="text-center">No se pudo contactar con el servidor central (Hub).</p>
                             {errorMessage && <p className="text-red-400 text-xs font-mono text-center">{errorMessage}</p>}
                        </>
                    ) : (
                        <>
                            <div className="bg-amber-500/10 backdrop-blur-md border border-amber-500/20 rounded-xl p-5 shadow-lg shadow-amber-900/10">
                                <p className="text-center text-amber-400 font-semibold mb-2 flex items-center justify-center gap-2">
                                    <AlertCircle className="w-4 h-4" />¿Cómo funciona?
                                </p>
                                <p className="text-center text-sm text-amber-200/80">
                                    Cada espacio de trabajo necesita su propio <strong className="text-amber-100 bg-amber-500/20 px-1 py-0.5 rounded">worker</strong> (contenedor aislado)
                                    para ejecutar comandos de forma segura.
                                </p>
                            </div>

                            <div className="bg-slate-900 border border-slate-700/50 rounded-xl p-4 space-y-3 shadow-inner">
                                <div className="flex justify-between items-center text-xs font-mono">
                                    <span className="text-slate-400 font-bold flex items-center gap-2">
                                        <Key className="w-3 h-3" /> WORKER TOKEN
                                    </span>
                                    <button onClick={() => navigator.clipboard.writeText(workerToken)} className="flex items-center gap-1 text-slate-500 hover:text-emerald-400 transition-colors">
                                        <Copy className="w-3 h-3" /> <span className="text-[10px]">Copiar</span>
                                    </button>
                                </div>
                                <code className="block w-full bg-black rounded border border-slate-800 p-2 text-yellow-400 text-sm font-mono break-all select-all">
                                    {workerToken}
                                </code>
                                <p className="text-[10px] text-slate-500">
                                    {isPersonalWorkspace
                                        ? 'Token personal: sincroniza archivos de tu espacio personal'
                                        : `Token de workspace compartido: ${workspaceId}`}
                                </p>
                            </div>

                            <div className="bg-emerald-500/5 border border-emerald-500/30 rounded-lg p-4">
                                <div className="flex items-center gap-2 mb-3">
                                    <div className="w-6 h-6 rounded-full bg-emerald-500/20 flex items-center justify-center text-emerald-400 text-xs font-bold">1</div>
                                    <h3 className="text-emerald-400 font-bold text-sm">Instalación Rápida (Un comando)</h3>
                                </div>
                                <p className="text-xs text-slate-400 mb-3">
                                    Ejecuta este comando en tu servidor Linux para instalar y configurar el worker automáticamente:
                                </p>
                                <div className="relative">
                                    <pre className="bg-black p-3 rounded border border-slate-800 text-xs overflow-x-auto">
                                        <code className="text-emerald-400 whitespace-pre-wrap break-all">
{quickInstallCommand}
                                        </code>
                                    </pre>
                                    <button
                                        onClick={() => navigator.clipboard.writeText(quickInstallCommand)}
                                        className="absolute top-2 right-2 px-2 py-1 bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-400 text-[10px] rounded flex items-center gap-1 transition-colors"
                                    >
                                        <Copy className="w-3 h-3" /> Copiar
                                    </button>
                                </div>
                            </div>

                            <div className="bg-slate-800/30 border border-slate-700 rounded-lg p-4">
                                <div className="flex items-center gap-2 mb-3">
                                    <div className="w-6 h-6 rounded-full bg-slate-600/50 flex items-center justify-center text-slate-300 text-xs font-bold">2</div>
                                    <h3 className="text-slate-300 font-bold text-sm">Instalación Manual (Paso a paso)</h3>
                                </div>

                                <div className="space-y-4 text-xs">
                                    <div>
                                        <p className="text-slate-500 mb-1 font-medium">Paso 1: Descargar el paquete</p>
                                        <div className="bg-black p-2 rounded border border-slate-800">
                                            <code className="text-blue-400">curl -fsSL {downloadUrl} -o edu-worker.deb</code>
                                        </div>
                                    </div>

                                    <div>
                                        <p className="text-slate-500 mb-1 font-medium">Paso 2: Instalar el paquete</p>
                                        <div className="bg-black p-2 rounded border border-slate-800">
                                            <code className="text-blue-400">sudo apt install ./edu-worker.deb</code>
                                        </div>
                                    </div>

                                    <div>
                                        <p className="text-slate-500 mb-1 font-medium">Paso 3: Agregar worker para este workspace</p>
                                        <div className="bg-black p-2 rounded border border-slate-800 overflow-x-auto">
                                            <code className="text-blue-400 whitespace-pre">
{workerRegistrationCommand}
                                            </code>
                                        </div>
                                    </div>

                                    <div className="border-t border-slate-700 pt-3 mt-3">
                                        <p className="text-slate-500 mb-2 font-medium">Comandos útiles:</p>
                                        <div className="bg-black p-2 rounded border border-slate-800 space-y-1">
                                            <p><code className="text-slate-400">sudo edu-worker-manager list</code> <span className="text-slate-600 ml-2"># Ver workers</span></p>
                                            <p><code className="text-slate-400">sudo edu-worker-manager status</code> <span className="text-slate-600 ml-2"># Estado</span></p>
                                            <p><code className="text-slate-400">sudo edu-worker-manager logs {workerToken.slice(0,12)}...</code> <span className="text-slate-600 ml-2"># Logs</span></p>
                                            <p><code className="text-slate-400">sudo edu-worker-manager remove {workerToken.slice(0,12)}...</code> <span className="text-slate-600 ml-2"># Eliminar</span></p>
                                            <p><code className="text-slate-400">sudo edu-worker-manager resync all</code> <span className="text-slate-600 ml-2"># Forzar resync</span></p>
                                        </div>
                                    </div>
                                </div>
                            </div>

                            <p className="text-[10px] text-slate-600 text-center pt-2">
                                El worker se conectará a: <code className="text-slate-500">{hubDisplayUrl}</code>
                            </p>
                        </>
                    )}
                </div>
            )}
        </div>
    </div>
  );
};

export default Terminal;
