// Makes the attendance page of Blueprint fit a phone. The site is made for a wide screen and cannot be changed,
// so the app adds these styles when it opens the page. If Blueprint changes its page, the worst case is the old wide view.
const PAGE = '/UI_TAT_028';

const CSS = `
  html, body { width: 100% !important; min-width: 0 !important; height: auto !important; overflow: hidden auto !important; }
  /* Only this page is needed here: no side menu. */
  #menuTile, #sideMenu, .mtos-btnMnu, #checkInOutBody .webix_resizer_x, #checkInOutBody .webix_spacer { display: none !important; }
  .mtos_wrap, .mtos_body, .mtos_body > div, .mtos-header, .mtos-widget-wrap, .mtos-widget, #checkInOutBody { left: 0 !important; width: 100% !important; min-width: 0 !important; margin-left: 0 !important; margin-right: 0 !important; padding-left: 0 !important; padding-right: 0 !important; box-sizing: border-box !important; }
  .mtos_wrap, .mtos_body, .mtos-widget-wrap, .mtos-widget, #checkInOutBody { height: auto !important; min-height: 0 !important; overflow: visible !important; }
  #headerTile { left: 0 !important; width: 100% !important; }
  #mtos-layout-name { flex: 1; width: auto !important; }
  /* Rows of the layout wrap, instead of running off the screen. */
  #checkInOutBody .webix_layout_line { display: flex !important; flex-wrap: wrap; gap: 8px; width: 100% !important; height: auto !important; margin: 0 !important; }
  #checkInOutBody > .webix_view > .webix_view { gap: 0; }
  #checkInOutBody .webix_layout_line .webix_layout_line .webix_layout_line { padding: 0 8px; box-sizing: border-box; }
  #checkInOutBody .webix_layout_line .webix_layout_line .webix_layout_line .webix_layout_line { padding: 0; }
  #checkInOutBody .webix_control { flex: 1 1 auto; height: 44px !important; margin: 0 !important; }
  #checkInOutBody .webix_el_box { width: 100% !important; height: 44px !important; }
  #checkInOutBody .webix_el_richselect .webix_el_box { display: flex !important; align-items: center; }
  #checkInOutBody .webix_el_richselect .webix_inp_label { flex: none; width: auto !important; margin-right: 8px; }
  #checkInOutBody .webix_el_richselect .webix_inp_static { flex: 1; width: auto !important; height: 36px !important; line-height: 34px !important; }
  #checkInOutBody .webix_input_icon { right: 4px !important; }
  #checkInOutBody .webix_el_button button { width: 100% !important; height: 38px !important; font-size: 15px !important; }
  /* A table that is too wide scrolls sideways by itself. */
  #checkInOutBody .webix_dtable { width: 100% !important; height: auto !important; margin: 0 !important; overflow: auto hidden !important; }
  /* The requests of one day: a few rows at most. */
  #checkInOutBody .gridLeaveRequest .webix_ss_body { height: 200px !important; overflow-y: auto !important; }
  .webix_win_content, .webix_win_body { max-width: 100vw !important; overflow: auto !important; }
`;

/** Runs in the page, so it can use nothing from outside. */
function adapt(page, css) {
  if (location.pathname !== page || window.isPhonePage) return;
  window.isPhonePage = true;
  const add = (tag, values) => (document.head ?? document.documentElement).appendChild(Object.assign(document.createElement(tag), values));
  const start = () => {
    document.querySelectorAll('meta[name=viewport]').forEach((item) => item.remove());
    add('meta', { name: 'viewport', content: 'width=device-width, initial-scale=1, maximum-scale=3' });
    add('style', { textContent: css });
  };
  if (document.head) start();
  else document.addEventListener('DOMContentLoaded', start);
  // The tables draw only the rows that fit their height: let them be as high as their rows.
  const timer = setInterval(() => {
    document.querySelectorAll('#checkInOutBody .webix_dtable:not([data-phone])').forEach((node) => {
      const table = window.webix?.$$?.(node);
      if (!table?.define) return;
      node.dataset.phone = 'yes';
      table.define({ autoheight: true });
      table.resize();
    });
  }, 500);
  setTimeout(() => clearInterval(timer), 60_000);
}

/** The code to run in the page. `true` keeps the web view quiet. */
export const phonePage = `(${adapt})(${JSON.stringify(PAGE)}, ${JSON.stringify(CSS)}); true;`;
