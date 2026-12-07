import { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged, User } from 'firebase/auth';
import { auth } from './lib/firebase';
import { fetchPublishedEvents } from './lib/firestoreStore';
import { EventRecord, TicketTypeRecord } from './lib/ticketing';
import { TopBar, AppSection } from './components/TopBar';
import { PublicPortal } from './components/PublicPortal';
import { AdminConsole } from './components/AdminConsole';
import { DocumentationView } from './components/DocumentationView';
import { ErrorBoundary } from './components/ErrorBoundary';

export default function App() {
  const [activeSection, setActiveSection] = useState<AppSection>('tickets');
  const [user, setUser] = useState<User | null>(null);
  const [events, setEvents] = useState<EventRecord[]>([]);
  const [ticketTypesByEvent, setTicketTypesByEvent] = useState<Record<string, TicketTypeRecord[]>>({});
  const [isLoadingCatalog, setIsLoadingCatalog] = useState(true);

  const loadCatalog = useCallback(async () => {
    setIsLoadingCatalog(true);
    try {
      const data = await fetchPublishedEvents();
      setEvents(data.events);
      setTicketTypesByEvent(data.ticketTypesByEvent);
    } catch {
      // Fallback to preview catalog if database rules/connection are not yet initialized
      setEvents([]);
      setTicketTypesByEvent({});
    } finally {
      setIsLoadingCatalog(false);
    }
  }, []);

  useEffect(() => {
    void loadCatalog();
    const unsubscribe = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
    });
    return unsubscribe;
  }, [loadCatalog]);

  const handlePrimaryAction = () => {
    if (activeSection === 'tickets') {
      setActiveSection('admin');
    } else {
      setActiveSection('tickets');
    }
  };

  return (
    <ErrorBoundary>
      <div className="min-h-screen flex flex-col bg-[#FAF5FF] text-slate-900">
        <TopBar
          activeSection={activeSection}
          onNavigate={setActiveSection}
          onPrimaryAction={handlePrimaryAction}
          isAuthenticated={Boolean(user)}
        />

        <div className="flex-1">
          {activeSection === 'tickets' && (
            <PublicPortal
              events={events}
              ticketTypesByEvent={ticketTypesByEvent}
              isLoadingCatalog={isLoadingCatalog}
              isPreviewCatalog={events.length === 0}
              onOpenAdmin={() => setActiveSection('admin')}
            />
          )}

          {activeSection === 'admin' && (
            <AdminConsole user={user} onCatalogUpdated={() => void loadCatalog()} />
          )}

          {activeSection === 'docs' && <DocumentationView />}
        </div>

        <footer className="border-t border-purple-200/80 bg-white py-6 px-6 mt-12">
          <div className="max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-4 text-xs text-slate-500">
            <span>KCM Ticketing · Multi-Event Registration &amp; Check-In</span>
            <div className="flex items-center gap-4">
              <button
                type="button"
                onClick={() => setActiveSection('tickets')}
                className="hover:text-slate-800"
              >
                Events
              </button>
              <button
                type="button"
                onClick={() => setActiveSection('admin')}
                className="hover:text-slate-800"
              >
                Organizer Portal
              </button>
              <button
                type="button"
                onClick={() => setActiveSection('docs')}
                className="hover:text-slate-800"
              >
                Setup Guide
              </button>
            </div>
          </div>
        </footer>
      </div>
    </ErrorBoundary>
  );
}
