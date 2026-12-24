import type { Words } from './ru'

const BOTS = 'You can play with bots even offline.'

const foes = (n: number): string => `${n} ${n === 1 ? 'opponent' : 'opponents'}`

export const en: Words = {
  decimal: '.',
  meters: (n) => `${n} m²`,
  teams: { 1: 'Lime', 2: 'Blueberry' },
  guns: ['Goo-47', 'Ka-Splat', 'Last Straw'],
  bots: [
    'Gelatino',
    'Aspic',
    'Sir Wobble',
    'Marmalade',
    'Pudding',
    'Custard',
    'Lady Blot',
    'Turkish D. Light',
    'Jiggles',
    'Taffy',
    'Blancmange',
    'Jam',
  ],
  bot: (n) => `Bot ${n}`,
  players: ['Wobbly', 'Plop', 'Gooey', 'Squirt', 'Gummy', 'Splatty', 'Sticky'],
  milk: ['MILK', 'for serious', 'jellies'],
  bursts: ['SPLAT!', 'PLOP!', 'BLUB!', 'SQUISH!', 'SLURP!', 'SPLOSH!'],

  maps: { tray: 'Tray', cake: 'Cake', fridge: 'Fridge' },
  modes: { paint: 'Paint it all', throne: 'Sugar throne', brawl: 'Jelly brawl' },
  foes,
  rule: {
    paint: 'Paint more floor than the other team in three minutes.',
    throne: (seconds) => `Paint the floor under the crown and hold it. The first team to hold it for a total of ${seconds} seconds wins.`,
    brawl: (whom) => `Paint doesn’t score here. The first team to pop ${whom} wins.`,
    anyFoes: (goals) => `${goals.slice(0, -1).join(', ')} or ${foes(goals[goals.length - 1] ?? 0)} (depending on team size)`,
  },
  task: {
    paint: 'Paint more floor than the other team',
    throne: (seconds) => `Paint the floor under the crown and hold it for ${seconds} seconds`,
    brawl: (n) => `Be the first to pop ${foes(n)}`,
  },
  goal: {
    brawl: (n) => `First to ${n} pops`,
    free: 'The throne is free',
    ours: 'The throne is yours',
    theirs: 'Enemies hold the throne',
  },
  verdict: {
    drawPaint: 'Both teams painted the same amount.',
    drawScore: 'Both teams have the same score.',
    paint: (team) => `Team ${team} painted more floor.`,
    throneGoal: (team, seconds) => `Team ${team} held the throne for ${seconds} seconds.`,
    throne: (team) => `Team ${team} held the throne longer.`,
    brawlGoal: (team, n) => `Team ${team} was the first to pop ${foes(n)}.`,
    brawl: (team) => `Team ${team} popped more opponents.`,
  },

  hud: {
    health: 'jelly',
    killer: 'Popped by',
    start: 'Let’s splat!',
    stop: 'Brushes down!',
    pops: ['splat', 'plop', 'squish', 'slurp', 'blub', 'splosh'],
    headshot: 'right in the eye',
    reloading: 'Reloading…',
    respawn: (seconds) => `Scooping you back up… ${seconds}`,
    side: (team, task) => `You’re on team ${team}. ${task}`,
    empty: 'Out of paint: hold Shift on your own paint',
    sticky: 'Sticky! Repaint the floor under you',
    dive: 'Shift on your own paint: dive in as slime',
  },

  menu: {
    lead: 'A jelly shooter set in a kitchen. Three maps, three modes and a whole lot of paint.',
    name: 'Your name',
    solo: 'Play with bots',
    create: 'Create a room',
    join: 'Join a room',
    settings: 'Settings',
    help: 'How to play',
  },
  soloTitle: 'Match with bots',
  play: 'Play',
  back: 'Back',
  ok: 'Got it',
  cancel: 'Cancel',
  toMenu: 'Main menu',

  picker: {
    mode: 'Mode',
    map: 'Map',
    size: 'Team size',
    versus: (n) => `${n} v ${n}`,
    bots: 'Bots',
    difficulty: 'Bot difficulty',
    levels: { easy: 'Sleepy', normal: 'Lively', hard: 'Angry' },
    summary: (mode, map) => `${mode}, ${map} map`,
  },

  settings: {
    title: 'Settings',
    sensitivity: 'Mouse sensitivity',
    sound: 'Sounds',
    music: 'Music',
    language: 'Language',
    done: 'Done',
  },

  help: {
    title: 'How to play',
    keys: [
      ['W A S D', 'move'],
      ['Space', 'jump'],
      ['Mouse', 'aim, left button to fire'],
      ['1 2 3', 'rifle, shotgun, sniper rifle'],
      ['R', 'reload'],
      ['Shift', 'dive into your own paint as slime'],
      ['Esc', 'pause'],
    ],
    slime:
      'As slime you move faster, bullets can’t hit you, and your ammo and health refill. You can even crawl up walls you’ve painted. You can’t shoot, and for 0.3 seconds on the way out you can get caught. Enemy paint slows you down.',
  },

  join: {
    invited: 'You’re invited to a room',
    title: 'Join a room',
    code: 'Code or link',
    example: 'For example, K7PMXQ',
    go: 'Join',
  },

  pause: {
    title: 'Paused',
    online: 'The online match keeps going: you can get painted while you think.',
    resume: 'Resume',
  },
  ready: { title: 'The match has started', text: 'Press the button to control your jelly with the mouse.' },

  room: {
    title: 'Room',
    invite: ['Send your friends the link or the code ', '. They can join mid-match too.'],
    host: 'host',
    you: 'you',
    empty: 'bot until someone joins',
    link: 'Room link',
    copy: 'Copy',
    copied: 'Copied',
    copyFailed: 'Press Ctrl+C',
    wait: 'Waiting for the host to start the match.',
    start: 'Start match',
    swap: 'Switch team',
    leave: 'Leave',
    creating: { title: 'Creating a room', text: 'Getting a code from the room server…' },
    joining: { title: 'Joining the room', text: 'Connecting to the host. This usually takes a couple of seconds.' },
    badCode: { title: 'That doesn’t look like a code', text: 'A room code is six characters, letters and digits. You can also paste the whole link.' },
  },

  result: {
    draw: 'Draw!',
    win: 'Victory!',
    loss: 'Defeat',
    columns: ['Jelly', 'Painted', 'Pops', 'Deaths'],
    hint: 'The host can start a new match.',
    again: 'Play again',
    lobby: 'Back to room',
  },

  crash: {
    title: 'Couldn’t start 3D',
    text: 'Your browser didn’t allow access to WebGL 2. Update it or turn on hardware acceleration in its settings, then reload the page.',
    reload: 'Reload',
  },
  failures: {
    'not-found': { title: 'Room not found', text: 'Check the code or ask for a new link: the host may have closed the room.' },
    network: { title: 'Can’t reach the room server', text: `Check your internet connection and try again. ${BOTS}` },
    timeout: {
      title: 'Couldn’t connect',
      text: `Your browsers couldn’t reach each other directly. This happens with a VPN or on work and mobile networks: turn off the VPN or switch networks. ${BOTS}`,
    },
    unsupported: { title: 'This browser can’t play online', text: `Open the game in an up-to-date version of Chrome, Edge or Firefox. ${BOTS}` },
    unknown: { title: 'Couldn’t connect', text: `Try again in a minute. ${BOTS}` },
  },
  endings: {
    full: { title: 'The room is full', text: 'All six spots are taken. Wait for one to open up or create your own room.' },
    version: { title: 'Different game versions', text: 'You and the host have different versions. Refresh the page and join again.' },
    'host-left': { title: 'The host left', text: 'The match was running in the host’s browser, so it ended for everyone. Create your own room or play with bots.' },
    lost: { title: 'Lost connection to the room', text: 'Nothing has come from the host for a while. Check your internet connection and rejoin with the same link.' },
    broken: { title: 'The room sent unreadable data', text: 'The host’s game may be modified or damaged. Join again or pick another room.' },
  },
}
