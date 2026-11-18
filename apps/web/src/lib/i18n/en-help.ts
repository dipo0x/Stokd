/** Ask Stokd's page-aware questions and their answers. Keys: help.<page>.<n>.q / .a, plus mix prompts help.<page>.ask.<n>. */
export const help = {
  // Anywhere (dashboard and pages without their own set)
  'help.home.1.q': 'What is Stokd?',
  'help.home.1.a':
    'Stokd lets you buy tokenized US stocks on Base, on your own or together with friends in a squad. Your money and your stock stay in your own wallet; Stokd never holds them.',
  'help.home.2.q': 'How do I add money?',
  'help.home.2.a':
    'Send USDC on Base to your wallet address (it’s in the top bar and on your portfolio). Card and bank deposits through a licensed provider are on the way.',
  'help.home.3.q': 'Is this investment advice?',
  'help.home.3.a':
    'No. Stokd shows live prices and builds mixes you ask for, but nothing here is investment advice. You review every line and approve every buy yourself.',
  'help.home.ask.1': 'A calm mix for a first buy',
  'help.home.ask.2': 'Whatever moved most today',

  // Squads list and a single squad
  'help.squads.1.q': 'What is a squad?',
  'help.squads.1.a':
    'A squad is one buy split between friends: a stock, a number of seats and a seat price in USDC. When every seat is taken before the deadline, Stokd buys the stock once with everyone’s USDC and sends each member their share.',
  'help.squads.2.q': 'How do I start a squad?',
  'help.squads.2.a':
    'In the Stokd app, open Squads and tap +, or open a stock and choose Start a squad. Pick the seats, the seat price and how long it stays open, take the first seat, then share the link with your friends.',
  'help.squads.3.q': 'What if a squad doesn’t fill?',
  'help.squads.3.a':
    'Nothing is bought. After the deadline everyone’s USDC goes back to the wallet that paid for the seat. No one, Stokd included, can send it anywhere else.',
  'help.squads.4.q': 'How do I join a squad?',
  'help.squads.4.a':
    'Open the squad and take a seat in the Stokd app; your wallet pays the seat price in USDC. Your connected AI agent can also find a squad and take a seat for you, inside the limits you set.',

  // Stocks list
  'help.stocks.1.q': 'What are tokenized stocks?',
  'help.stocks.1.a':
    'Tokens on Base that track a US company’s share price. They give no ownership or voting rights in the company, and you can hold, send or sell them from your own wallet.',
  'help.stocks.2.q': 'How do I buy a stock?',
  'help.stocks.2.a':
    'Open a stock, enter how much USDC to spend and check the live quote. Your passkey approves the buy and the stock lands in your wallet. You can also ask me for a mix and buy several at once.',
  'help.stocks.3.q': 'Where do the prices come from?',
  'help.stocks.3.a': 'Live market data and price feeds for each stock, plus its trading pool on Base. Nothing on Stokd is a made-up number.',
  'help.stocks.ask.1': '$50 across the chip makers',
  'help.stocks.ask.2': 'Equal weight on the big five',

  // One stock ({symbol} is filled in)
  'help.stock.1.q': 'How do I buy {symbol}?',
  'help.stock.1.a':
    'Use the buy panel on this page: enter the USDC amount, check the quote and approve with your passkey. {symbol} lands in your wallet once the trade settles on Base.',
  'help.stock.2.q': 'Can I buy {symbol} with friends?',
  'help.stock.2.a':
    'Yes. Start a {symbol} squad in the Stokd app: choose the seats and seat price and share the link. When it fills, Stokd buys once and everyone gets their share.',
  'help.stock.ask.1': 'Put $25 into {symbol}',
  'help.stock.ask.2': '$50 split between {symbol} and similar stocks',

  // Portfolio
  'help.portfolio.1.q': 'How is my portfolio valued?',
  'help.portfolio.1.a':
    'Each stock you hold is valued at its live price. Profit and loss compares that with what you put in.',
  'help.portfolio.2.q': 'Where is my money kept?',
  'help.portfolio.2.a':
    'In your own wallet. Stokd never holds your USDC or your stock, so it can’t move or freeze them.',
  'help.portfolio.ask.1': 'Balance my portfolio with $50 more',

  // Agents
  'help.agents.1.q': 'How do I connect Claude?',
  'help.agents.1.a':
    'Copy the connector address on this page. In Claude, open Settings, then Connectors, add a custom connector with that address and approve it on the Stokd page that opens.',
  'help.agents.2.q': 'What can my agent do?',
  'help.agents.2.a':
    'Look up stocks and squads, read your portfolio and your limits. Buying and taking seats only ever happens inside the limits you sign here; anything bigger waits for you.',
  'help.agents.3.q': 'How do the limits work?',
  'help.agents.3.a':
    'You choose a per-buy amount and a daily amount. The daily cap is a spend permission signed by your wallet, so Base enforces it. Remove it here any time.',

  // Sponsor
  'help.sponsor.1.q': 'What is sponsoring?',
  'help.sponsor.1.a':
    'You fund someone and set the rules once: a weekly cap, a per-buy cap and which stocks are allowed. Inside the rules they buy on their own; outside them, you get a request to approve.',
  'help.sponsor.2.q': 'Can I get my money back?',
  'help.sponsor.2.a': 'Yes. What hasn’t been spent stays yours: withdraw it or close the sponsorship from its page at any time.',
} as const;
