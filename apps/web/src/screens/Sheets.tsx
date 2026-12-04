import { Component, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useStore } from '../lib/store';
import { Sheet } from '../ui/kit';
import { BusinessMarketScreen } from './business';
import { CatalogScreen } from './catalog';
import { ChatScreen, ChatsScreen } from './chat';
import { HomesScreen } from './homes';
import { InteriorScreen } from './interior';
import { CharacterScreen } from './character';
import { MarketScreen } from './market';
import { BankScreen, HelpScreen, MoreScreen, NotificationsScreen, PremiumScreen, ProjectsScreen, PropertiesScreen, ReportScreen, SettingsScreen } from './more';
import { ChampionshipsScreen, CitiesScreen, FriendsScreen, OrgScreen, ProjectScreen, RankingsScreen, SeasonScreen, TradesScreen } from './social';
import { WorkScreen } from './work';
import { BuildingSheet, PlayerSheet, PlotSheet, TerritorySheet } from './world';

type ScreenDef = { title: string; tall?: boolean; render: (param?: string | number) => ReactNode };

const SCREENS: Record<string, ScreenDef> = {
  bank: { title: 'more.bank', tall: true, render: () => <BankScreen /> },
  properties: { title: 'more.properties', tall: true, render: () => <PropertiesScreen /> },
  business: { title: 'more.business', tall: true, render: () => <BusinessMarketScreen /> },
  homes: { title: 'more.homes', tall: true, render: () => <HomesScreen /> },
  projects: { title: 'more.projects', tall: true, render: () => <ProjectsScreen /> },
  project: { title: 'more.projects', tall: true, render: (p) => <ProjectScreen param={p} /> },
  org: { title: 'more.org', tall: true, render: (p) => <OrgScreen param={p} /> },
  cities: { title: 'more.cities', tall: true, render: (p) => <CitiesScreen param={p} /> },
  city: { title: 'more.cities', tall: true, render: (p) => <CitiesScreen param={p ?? 1} /> },
  rankings: { title: 'more.rankings', tall: true, render: () => <RankingsScreen /> },
  season: { title: 'more.season', tall: true, render: () => <SeasonScreen /> },
  championships: { title: 'more.championships', tall: true, render: (p) => <ChampionshipsScreen param={p} /> },
  friends: { title: 'more.friends', tall: true, render: () => <FriendsScreen /> },
  chats: { title: 'chat.list', tall: true, render: () => <ChatsScreen /> },
  chat: { title: 'chat.title', tall: true, render: (p) => <ChatScreen param={p} /> },
  trades: { title: 'more.trades', tall: true, render: (p) => <TradesScreen param={p} /> },
  notifications: { title: 'more.notifications', tall: true, render: () => <NotificationsScreen /> },
  premium: { title: 'more.premium', tall: true, render: () => <PremiumScreen /> },
  settings: { title: 'more.settings', tall: true, render: () => <SettingsScreen /> },
  help: { title: 'more.help', tall: true, render: () => <HelpScreen /> },
  catalog: { title: 'catalog.title', tall: true, render: () => <CatalogScreen /> },
  report: { title: 'report.title', render: (p) => <ReportScreen param={p} /> },
};

/** Keeps one broken screen from blanking the whole app; resets when the screen changes. */
class Boundary extends Component<{ children: ReactNode; onClose: () => void }, { error: Error | null }> {
  override state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  override render() {
    if (!this.state.error) return this.props.children;
    return (
      <Sheet title="⚠" onClose={this.props.onClose}>
        <p className="text-sm text-coral">{this.state.error.message}</p>
      </Sheet>
    );
  }
}

/** Renders the active tab screen and, above it, the active contextual sheet (building, plot, player, screen). */
export function Sheets() {
  const { t } = useTranslation();
  const tab = useStore((s) => s.tab);
  const sheet = useStore((s) => s.sheet);
  const close = useStore((s) => s.close);
  let content: ReactNode = null;
  if (sheet?.kind === 'interior')
    return (
      <Boundary key={`i:${sheet.id}:${sheet.unit ?? ''}`} onClose={close}>
        <InteriorScreen id={sheet.id} unit={sheet.unit} />
      </Boundary>
    );
  if (sheet?.kind === 'building') content = <BuildingSheet key={sheet.id} id={sheet.id} />;
  else if (sheet?.kind === 'plot') content = <PlotSheet key={sheet.id} id={sheet.id} />;
  else if (sheet?.kind === 'player') content = <PlayerSheet key={sheet.publicId} publicId={sheet.publicId} />;
  else if (sheet?.kind === 'screen' && sheet.screen === 'territory') content = <TerritorySheet param={String(sheet.param ?? '')} />;
  else if (sheet?.kind === 'screen') {
    const def = SCREENS[sheet.screen];
    if (def)
      content = (
        <Sheet key={`${sheet.screen}:${sheet.param ?? ''}`} title={t(def.title)} onClose={close} tall={def.tall}>
          {def.render(sheet.param)}
        </Sheet>
      );
  } else if (tab === 'character') content = <CharacterScreen />;
  else if (tab === 'work') content = <WorkScreen />;
  else if (tab === 'market') content = <MarketScreen />;
  else if (tab === 'more') content = <MoreScreen />;
  if (!content) return null;
  const key = sheet ? JSON.stringify(sheet) : tab;
  const dismiss = () => (sheet ? close() : useStore.getState().setTab('world'));
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-[68px] top-0 z-30 [&>*]:pointer-events-auto">
      <Boundary key={key} onClose={dismiss}>
        {content}
      </Boundary>
    </div>
  );
}
