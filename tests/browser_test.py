from pathlib import Path
import os
from playwright.sync_api import sync_playwright
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from functools import partial
from threading import Thread

root = Path(__file__).resolve().parents[1]
server=ThreadingHTTPServer(('127.0.0.1',0),partial(SimpleHTTPRequestHandler,directory=str(root)))
Thread(target=server.serve_forever,daemon=True).start()
base=f'http://127.0.0.1:{server.server_port}/'
with sync_playwright() as p:
    options={'headless':True}
    if os.environ.get('CHROMIUM_PATH'): options['executable_path']=os.environ['CHROMIUM_PATH']
    browser = p.chromium.launch(**options)
    page = browser.new_page(viewport={'width': 1240, 'height': 290})
    errors=[]
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.goto(base+'preview.html')
    names=page.locator('.card-link')
    assert names.count()==13
    assert names.first.inner_text().startswith('2K181')
    page.locator('#desc').click()
    desc_names=names.all_inner_texts()
    assert desc_names[-1].startswith('2K181')
    page.locator('#search').fill('4K')
    assert names.count()==6
    page.locator('#scroll').evaluate('(el) => el.scrollTop=100')
    names.last.click()
    before_scroll=page.locator('#scroll').evaluate('(el) => el.scrollTop')
    assert before_scroll>0
    assert page.locator('#demo-card').is_visible()
    page.get_by_role('button',name='カードを閉じる',exact=True).click()
    assert not page.locator('#demo-card').is_visible()
    assert page.locator('#desc').get_attribute('aria-pressed')=='true'
    assert page.locator('#search').input_value()=='4K'
    assert page.locator('#scroll').evaluate('(el) => el.scrollTop')==before_scroll
    page.reload()
    assert page.locator('#desc').get_attribute('aria-pressed')=='true'
    assert page.locator('#search').input_value()=='4K'
    page.locator('#search').fill('')
    page.locator('#asc').click()
    page.locator('#list').select_option('b')
    assert 0<names.count()<13
    page.locator('#list').select_option('')
    page.set_viewport_size({'width':1240,'height':475})
    page.locator('#scroll').evaluate('(el) => el.scrollTop=0')
    assert not errors,errors
    print('PASS preview: filters, sorting, dialog close, state reload, list filter')
    # Mock the official SDK. Tests API calls, not actual Trello behavior.
    sdk='''window.TrelloPowerUp={iframe(){return {getContext:()=>({member:'mock-user',theme:'light'}),board:async()=>({id:'mock-board',name:'Mock board',members:[],labels:[]}),lists:async()=>[{id:'a',name:'List A'}],cards:async()=>[{id:'abc',name:'4K200AA',idList:'a',url:'https://trello.com/c/abc'},{id:'def',name:'4K100AA',idList:'a',url:'https://trello.com/c/def'},{id:'skip',name:'12/14休み',idList:'a'}],render:(cb)=>{window.mockRender=cb;cb()},showCard:async(id)=>{window.openedCardId=id},get:async()=>null,set:async()=>{}}}};'''
    page.route('https://p.trellocdn.com/power-up.min.js',lambda r:r.fulfill(content_type='application/javascript',body=sdk))
    page.goto(base+'table.html')
    page.locator('.card-link').first.wait_for()
    assert page.locator('.card-link').count()==2
    assert page.locator('.card-link').first.inner_text()=='4K100AA'
    page.locator('#desc').click()
    page.locator('.card-link').first.click()
    page.wait_for_function('window.openedCardId === "abc"')
    page.evaluate('window.mockRender()')
    assert page.locator('.card-link').first.inner_text()=='4K200AA'
    assert page.locator('#desc').get_attribute('aria-pressed')=='true'
    assert not errors,errors
    print('PASS SDK mock: t.cards, t.showCard, refresh and order preservation')
    browser.close()

server.shutdown()
