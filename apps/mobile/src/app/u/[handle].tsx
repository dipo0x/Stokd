import { useLocalSearchParams } from 'expo-router';

import { PortfolioView } from '@/features/portfolio/PortfolioView';

export default function UserPortfolio() {
  const { handle } = useLocalSearchParams<{ handle: string }>();
  return <PortfolioView handle={String(handle)} />;
}
