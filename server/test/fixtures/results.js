// Transcribed from three real #league-games posts (Northern Nightmares vs Philadelphia Phantoms, Test Season).
const head = '      MIN PTS SHM SHA    SH% AST  TO TKE INT  SV  GA    SV%';
const table = (rows, total, viol) =>
  '```\n' + head + '\n' + rows.join('\n') + '\n' + '-'.repeat(70) + '\nTEAM TOTAL      ' + total + '\nViolations ' + viol + '  |  Timeouts 0\n```';

export const game1 = {
  author: { name: 'League game - Season Test Season' },
  title: 'Final: Northern Nightmares 7 - 15 Philadelphia Phantoms',
  description: 'Philadelphia Phantoms win',
  fields: [
    { name: 'MVP', value: '**bobe_rt**\n8 PTS, 1 AST, 3 TKE, 9 INT, 47.1% SH%', inline: true },
    { name: 'Goalkeeper', value: '**shopsovereign**\n19 SV, 73.1% SV%', inline: true },
    { name: 'Defensive', value: '**bobe_rt**\n3 TKE, 9 INT', inline: true },
    {
      name: 'Northern Nightmares',
      value: table(
        [
          'CommissarClash  20:09   0   0   0      -   0   0   0   1  13  15  46.4%',
          'FreeHvnter       9:54   0   0   6     0%   0   4   1   3   0   0      -',
          'p2kuru          20:09   2   2  13  15.4%   3   4   1   9   0   0      -',
          's0nguapo        20:05   5   5  22  22.7%   0   3   0   9   0   0      -',
          'JT2416          10:13   0   0   6     0%   1   0   1   2   0   0      -',
        ],
        '7   7  47  14.9%   4  11   3  24  13  15  46.4%',
        4
      ),
    },
    {
      name: 'Philadelphia Phantoms',
      value: table(
        [
          'bobe_rt         20:09   8   8  17  47.1%   1   6   3   9   0   0      -',
          'cchoate01       11:29   0   0   2     0%   1   1   0   3   0   0      -',
          'xWideRecieverx  11:43   2   2   7  28.6%   1   0   0   2   0   0      -',
          'shopsovereign   20:09   0   0   0      -   3   0   0   0  19   7  73.1%',
          'scodeur          8:25   4   4  15  26.7%   2   0   0   0   0   0      -',
          'nihaIszn         8:40   1   1   2    50%   1   0   2   3   0   0      -',
        ],
        '15  15  43  34.9%   9   7   5  17  19   7  73.1%',
        3
      ),
    },
  ],
  footer: { text: 'Game ID 20261212-010220-0d5832 - logged automatically by the League Server' },
};

export const game3 = {
  description: 'League game - Season Test Season\n**Final: Northern Nightmares 18 - 20 Philadelphia Phantoms**\nPhiladelphia Phantoms win in overtime',
  fields: [
    { name: 'MVP', value: '**p2kuru**\n4 PTS, 4 AST, 1 TKE, 8 INT, 30.8% SH%' },
    { name: 'Goalkeeper', value: '**xWideRecieverx**\n5 SV, 62.5% SV%' },
    { name: 'Defensive', value: '**s0nguapo**\n3 TKE, 7 INT' },
    {
      name: 'Northern Nightmares',
      value: table(
        [
          'CommissarClash  10:55   0   0   0      -   0   0   0   0   4   9  30.8%',
          'FreeHvnter      15:25   3   3   7  42.9%   0   0   0   3   0   0      -',
          'p2kuru          20:53   4   4  13  30.8%   4   3   1   8   8   9  47.1%',
          's0nguapo        20:53   5   3  11  27.3%   3   5   3   7   0   0      -',
          'JT2416          15:29   6   4  13  30.8%   1   3   2   6   0   0      -',
        ],
        '18  14  44  31.8%   8  11   6  24  12  18    40%',
        4
      ),
    },
    {
      name: 'Philadelphia Phantoms',
      value: table(
        [
          'bobe_rt         20:54   4   4  11  36.4%   4   0   2   3   7  11  38.9%',
          'cchoate01       12:20   0   0   3     0%   2   2   0   5   0   0      -',
          'xWideRecieverx  15:45   5   3   3   100%   2   1   0   1   5   3  62.5%',
          'shopsovereign   13:40   4   4  12  33.3%   1   7   3   4   0   0      -',
          'scodeur         10:46   7   7  11  63.6%   1   1   0   5   0   0      -',
          'nihaIszn        10:11   0   0   4     0%   0   0   0   3   0   0      -',
        ],
        '20  18  44  40.9%  10  11   5  21  12  14  46.2%',
        5
      ),
    },
  ],
  footer: { text: 'Game ID 20261212-015316-0d5832 - logged automatically by the League Server' },
};
