(() => {
  'use strict';
  const asset = name => new URL(name, window.location.href).href;
  window.TrelloPowerUp.initialize({
    'board-buttons': function () {
      return [{
        icon: { dark: asset('sort-light.svg'), light: asset('sort-dark.svg') },
        text: '制作カード一覧', condition: 'signedIn',
        callback: t => t.boardBar({
          url: asset('table.html?v=1.6.0'), title: '制作カード一覧',
          height: 650, resizable: true, accentColor: '#0055CC'
        })
      }];
    }
  });
})();
