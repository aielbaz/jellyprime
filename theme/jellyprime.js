/* JellyPrime home banner. Uses Jellyfin's own ApiClient for data and its own
   itemAction shortcuts for playback, so resume, transcoding and casting
   behave exactly as they do everywhere else in the app. */
(function () {
    'use strict';

    var SLIDES = 6;
    var ROTATE_MS = 9000;
    var RELOAD_MS = 30 * 60 * 1000;

    var root = document.documentElement;
    var reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    var cache = null;      // { key, at, promise }
    var hero = null;
    var queued = false;

    function el(tag, cls, attrs) {
        var n = document.createElement(tag);
        if (cls) n.className = cls;
        Object.keys(attrs || {}).forEach(function (k) { n.setAttribute(k, attrs[k]); });
        return n;
    }

    function icon(name) {
        return el('span', 'material-icons ' + name, { 'aria-hidden': 'true' });
    }

    function query(api, extra) {
        var o = {
            userId: api.getCurrentUserId(),
            recursive: true,
            includeItemTypes: 'Movie,Series',
            imageTypes: 'Backdrop',
            sortBy: 'Random',
            limit: 18,
            fields: 'Overview,Genres,ChildCount',
            enableTotalRecordCount: false
        };
        Object.keys(extra || {}).forEach(function (k) { o[k] = extra[k]; });
        return api.getJSON(api.getUrl('Items', o)).then(function (r) { return r.Items || []; });
    }

    function pick(items) {
        var logos = items.filter(function (i) { return i.ImageTags && i.ImageTags.Logo; });
        var rest = items.filter(function (i) { return logos.indexOf(i) < 0; });
        return logos.concat(rest).slice(0, SLIDES);
    }

    function load(api) {
        var key = api.serverId() + api.getCurrentUserId();
        if (cache && cache.key === key && Date.now() - cache.at < RELOAD_MS) return cache.promise;
        var promise = query(api, { isPlayed: false }).then(function (items) {
            return items.length >= 3 ? items : query(api);
        }).then(pick);
        cache = { key: key, at: Date.now(), promise: promise };
        promise.catch(function () { cache = null; });
        return promise;
    }

    /* What the Play button should start: the film itself, or the next episode. */
    function target(api, item) {
        if (item._target) return item._target;
        if (item.Type !== 'Series') {
            // Refetch, so the resume point is right after watching something.
            item._target = api.getItem(api.getCurrentUserId(), item.Id).catch(function () { return item; });
        } else {
            item._target = api.getJSON(api.getUrl('Shows/NextUp', {
                userId: api.getCurrentUserId(), seriesId: item.Id, limit: 1, enableResumable: true
            })).then(function (r) { return (r.Items && r.Items[0]) || item; }, function () { return item; });
        }
        return item._target;
    }

    function image(api, item, type, tag, width) {
        return api.getUrl('Items/' + item.Id + '/Images/' + type, { tag: tag, maxWidth: width, quality: 88 });
    }

    /* Title logos come in every shape, some with empty space around them, so one
       fixed box makes some huge and others tiny. Find the part that is drawn; the
       stylesheet then gives every logo about the same area, on every page. */
    var shapes = {};        // logo url -> promise of the drawn part, or null

    function shape(url) {
        if (!shapes[url]) shapes[url] = new Promise(function (done) {
            var small = new URL(url, location.href);
            small.searchParams.set('maxWidth', 800);
            var img = new Image();
            img.onerror = function () { delete shapes[url]; done(null); };
            img.onload = function () {
                var w = img.naturalWidth, h = img.naturalHeight;
                if (!w || !h) return done(null);
                var box = { x: 0, y: 0, w: 1, h: 1, ratio: w / h };
                try {
                    var scale = Math.min(1, 400 / Math.max(w, h));
                    var canvas = el('canvas');
                    var cw = canvas.width = Math.ceil(w * scale);
                    var ch = canvas.height = Math.ceil(h * scale);
                    var ctx = canvas.getContext('2d');
                    ctx.drawImage(img, 0, 0, cw, ch);
                    var px = ctx.getImageData(0, 0, cw, ch).data;
                    var left = cw, right = -1, top = ch, bottom = -1;
                    for (var y = 0; y < ch; y++) {
                        for (var x = 0; x < cw; x++) {
                            if (px[(y * cw + x) * 4 + 3] < 24) continue;
                            left = Math.min(left, x);
                            right = Math.max(right, x);
                            top = Math.min(top, y);
                            bottom = y;
                        }
                    }
                    if (right >= 0) {
                        box = { x: left / cw, y: top / ch, w: (right - left + 1) / cw, h: (bottom - top + 1) / ch };
                        box.ratio = (w * box.w) / (h * box.h);
                    }
                } catch (e) { /* image from another address: use the whole file */ }
                done(box);
            };
            img.src = small.href;
        });
        return shapes[url];
    }

    function fitLogo(node, box) {
        var s = node.style;
        box = box || { x: 0, y: 0, w: 1, h: 1, ratio: 3 };
        s.setProperty('--jp-ratio', box.ratio.toFixed(4));
        s.setProperty('--jp-root', Math.sqrt(box.ratio).toFixed(4));
        s.backgroundSize = 100 / box.w + '% ' + 100 / box.h + '%';
        s.backgroundPosition = (box.w < 1 ? box.x / (1 - box.w) * 100 : 0) + '% ' +
            (box.h < 1 ? box.y / (1 - box.h) * 100 : 0) + '%';
        node.classList.add('jp-fit');
    }

    // Jellyfin sets the logo of a detail page by itself, whenever it has loaded.
    function watchDetailLogo(node) {
        var last = '';
        function check() {
            var url = (/url\(["']?(.*?)["']?\)/.exec(node.style.backgroundImage) || [])[1] || '';
            if (url === last) return;
            last = url;
            node.classList.remove('jp-fit');
            if (url) shape(url).then(function (box) { if (last === url) fitLogo(node, box); });
        }
        node._jpLogo = true;
        new MutationObserver(check).observe(node, { attributes: true, attributeFilter: ['style'] });
        check();
    }

    function logoUrl(api, item) {
        return item.ImageTags && item.ImageTags.Logo ? image(api, item, 'Logo', item.ImageTags.Logo, 1600) : '';
    }

    function runtime(item) {
        if (item.Type === 'Series') {
            return item.ChildCount ? item.ChildCount + (item.ChildCount === 1 ? ' season' : ' seasons') : '';
        }
        var m = Math.round((item.RunTimeTicks || 0) / 6e8);
        if (!m) return '';
        return m < 60 ? m + ' min' : Math.floor(m / 60) + ' h ' + (m % 60) + ' min';
    }

    function Hero(api, items) {
        var self = this;
        this.api = api;
        this.items = items;
        items.forEach(function (i) { i._target = null; });
        this.index = -1;
        this.held = false;
        this.node = el('section', 'jp-hero', { 'aria-label': 'Featured' });
        this.art = el('div', 'jp-art');
        this.body = el('div', 'jp-body');
        this.dots = el('div', 'jp-dots');
        this.node.append(this.art, this.body, this.dots);

        if (items.length > 1) {
            items.forEach(function (item, i) {
                var b = el('button', '', { type: 'button', 'aria-label': item.Name });
                b.addEventListener('click', function () { self.show(i); });
                self.dots.append(b);
            });
        }

        // Mouse only: a tap also "enters", and would stop the slides for good.
        this.node.addEventListener('pointerenter', function (e) { self.held = e.pointerType === 'mouse'; });
        this.node.addEventListener('pointerleave', function () { self.held = false; });

        var startX = null;
        this.node.addEventListener('touchstart', function (e) { startX = e.touches[0].clientX; }, { passive: true });
        this.node.addEventListener('touchend', function (e) {
            if (startX === null) return;
            var dx = e.changedTouches[0].clientX - startX;
            startX = null;
            if (Math.abs(dx) > 50) self.show(self.index + (dx < 0 ? 1 : -1));
        }, { passive: true });

        this.timer = setInterval(function () {
            var busy = self.held || self.node.contains(document.activeElement);
            if (busy || document.hidden || reduced.matches || !visible(self.node) || window.scrollY > 300) return;
            if (Date.now() - self.at >= ROTATE_MS) self.show(self.index + 1);
        }, 1000);

        this.show(0);
    }

    Hero.prototype.show = function (i) {
        var self = this;
        var first = this.index < 0;
        i = (i + this.items.length) % this.items.length;
        this.at = Date.now();
        if (i === this.index) return;
        this.index = i;
        var item = this.items[i];

        Array.prototype.forEach.call(this.dots.children, function (d, n) {
            d.setAttribute('aria-current', String(n === i));
        });

        // Words and artwork change together, once the artwork is here.
        var swapped = first;
        function swap() {
            if (swapped || self.index !== i) return;
            swapped = true;
            self.at = Date.now();
            self.body.classList.add('swap');
            setTimeout(function () {
                if (self.index !== i) return;
                self.fill(item);
                self.body.classList.remove('swap');
            }, 350);
        }

        var img = el('img', '', { alt: '' });
        img.onerror = swap;
        img.onload = function () {
            if (self.index !== i) return;
            swap();
            var old = Array.prototype.slice.call(self.art.children);
            self.art.append(img);
            img.getBoundingClientRect(); // commit opacity 0 before fading in
            img.classList.add('on');
            setTimeout(function () { old.forEach(function (o) { o.remove(); }); }, 1000);
        };
        img.src = image(this.api, item, 'Backdrop/0', item.BackdropImageTags[0], window.innerWidth > 1920 ? 3840 : 1920);

        var logo = logoUrl(this.api, item);
        if (logo) shape(logo); // measured by the time the words change
        if (first) this.fill(item);
        else setTimeout(swap, 5000);
    };

    Hero.prototype.fill = function (item) {
        var api = this.api;
        var name = el('h2', 'jp-title');
        var url = logoUrl(api, item);
        if (url) {
            var logo = el('div', 'jp-logo', { role: 'img', 'aria-label': item.Name });
            var file = new Image();
            file.onload = function () {
                shape(url).then(function (box) {
                    logo.style.backgroundImage = 'url("' + url + '")';
                    fitLogo(logo, box);
                });
            };
            file.onerror = function () { name.textContent = item.Name; };
            file.src = url;
            name.append(logo);
        } else {
            name.textContent = item.Name;
        }

        var meta = el('div', 'jp-meta');
        [item.ProductionYear, runtime(item), (item.Genres || []).slice(0, 2).join(', ')].forEach(function (t) {
            if (!t) return;
            var s = el('span');
            s.textContent = t;
            meta.append(s);
        });
        if (item.OfficialRating) {
            var r = el('span', 'badge');
            r.textContent = item.OfficialRating;
            meta.append(r);
        }

        var text = el('p', 'jp-text');
        text.textContent = item.Overview || '';

        this.body.replaceChildren(name, meta, text, this.actions(item));
    };

    Hero.prototype.actions = function (item) {
        var api = this.api;
        // emby-itemscontainer is what listens for .itemAction clicks. It has to come
        // from markup: Jellyfin's custom-element polyfill rejects createElement options.
        var holder = el('div');
        holder.innerHTML = '<div is="emby-itemscontainer" class="jp-actions" data-contextmenu="false"></div>';
        var row = holder.firstChild;

        var play = el('button', 'jp-play itemAction', { type: 'button', 'data-action': 'resume' });
        var label = el('span');
        play.append(icon('play_arrow'), label);

        function aim(t) {
            var ticks = (t.UserData && t.UserData.PlaybackPositionTicks) || 0;
            play.setAttribute('data-id', t.Id);
            play.setAttribute('data-serverid', t.ServerId || api.serverId());
            play.setAttribute('data-type', t.Type);
            play.setAttribute('data-mediatype', t.MediaType || 'Video');
            play.setAttribute('data-isfolder', String(!!t.IsFolder));
            play.setAttribute('data-positionticks', ticks);
            label.textContent = (ticks ? 'Resume' : 'Play') +
                (t.Type === 'Episode' && t.IndexNumber != null ? ' S' + t.ParentIndexNumber + ' E' + t.IndexNumber : '');
        }
        aim(item);
        target(api, item).then(aim);

        var fav = el('button', 'jp-icon', { type: 'button', title: 'Favorite', 'aria-label': 'Favorite' });
        fav.append(icon('favorite'));
        function paint() {
            var on = !!(item.UserData && item.UserData.IsFavorite);
            fav.setAttribute('aria-pressed', String(on));
            fav.firstChild.className = 'material-icons ' + (on ? 'favorite' : 'favorite_border');
        }
        paint();
        fav.addEventListener('click', function () {
            var next = !(item.UserData && item.UserData.IsFavorite);
            api.updateFavoriteStatus(api.getCurrentUserId(), item.Id, next).then(function () {
                item.UserData = item.UserData || {};
                item.UserData.IsFavorite = next;
                paint();
            });
        });

        var info = el('a', 'jp-icon', {
            title: 'Details', 'aria-label': 'Details',
            href: '#/details?id=' + item.Id + '&serverId=' + (item.ServerId || api.serverId())
        });
        info.append(icon('info'));

        row.append(play, fav, info);

        // Coming back to the page: the resume point or the heart may have changed.
        this.refresh = function () {
            item._target = null;
            target(api, item).then(aim);
            api.getItem(api.getCurrentUserId(), item.Id).then(function (now) {
                item.UserData = now.UserData;
                paint();
            }, function () { /* keep what is shown */ });
        };
        return row;
    };

    Hero.prototype.destroy = function () {
        clearInterval(this.timer);
        this.node.remove();
    };

    function visible(node) {
        return node.isConnected && node.getClientRects().length > 0;
    }

    function currentTab() {
        var tabs = document.querySelectorAll('#indexPage:not(.hide) #homeTab');
        return tabs[tabs.length - 1];
    }

    /* Detail pages have two layouts, with and without artwork. Choose before the
       page is shown instead of waiting for the image to download. */
    var artwork = {};       // item id -> { has: a backdrop exists, cover: poster url }
    var detailId = null;
    var shownHash = location.hash;  // address of the page on screen

    /* The address changes a moment before the page does. Switch layouts together
       with the page, or the old one is briefly drawn in the new one's layout. */
    function pageSwap() {
        shownHash = location.hash;
        layoutDetail(window.ApiClient);
    }

    function cover(api, item) {
        var own = item.ImageTags && item.ImageTags.Primary;
        var from = item.SeriesPrimaryImageTag ? item.SeriesId : item.AlbumPrimaryImageTag ? item.AlbumId : null;
        var tag = own || item.SeriesPrimaryImageTag || item.AlbumPrimaryImageTag;
        // It is blurred, so a small file is enough.
        return tag ? api.getScaledImageUrl(own ? item.Id : from, { type: 'Primary', tag: tag, maxWidth: 240 }) : '';
    }

    function layoutDetail(api) {
        if (shownHash !== location.hash) return;
        var match = /^#\/details\?(?:.*&)?id=([^&]+)/.exec(location.hash);
        var id = match && match[1];
        if (id === detailId) return;
        if (!id) {
            detailId = null;
            root.classList.remove('jp-wait');
            return;
        }
        if (!api || !api.getCurrentUserId()) return;
        detailId = id;

        function decide(has, cover) {
            if (detailId !== id) return;
            root.classList.toggle('jp-no-art', !has);
            if (cover) root.style.setProperty('--jp-cover', 'url("' + cover + '")');
            else root.style.removeProperty('--jp-cover');
            root.classList.remove('jp-wait');
        }

        var user = api.getCurrentUserId();
        var off = false;
        try { off = localStorage.getItem(user + '-detailsBanner') === 'false'; } catch (e) { /* storage blocked */ }
        if (off) return decide(false);
        if (id in artwork) return decide(artwork[id].has, artwork[id].cover);

        root.classList.add('jp-wait');
        setTimeout(function () { if (detailId === id) root.classList.remove('jp-wait'); }, 2500);
        api.getItem(user, id).then(function (item) {
            var has = !!((item.BackdropImageTags || []).length || (item.ParentBackdropImageTags || []).length);
            artwork[id] = { has: has, cover: has ? '' : cover(api, item) };
            decide(has, artwork[id].cover);
        }, function () { decide(true); });
    }

    /* "Season 1 - 4. Title" becomes two lines, so the episode is what you read. */
    function splitTitle() {
        document.querySelectorAll('#itemDetailPage h3.itemName:not(.jp-split) .button-link').forEach(function (link) {
            var rest = link.nextSibling;
            if (!rest || rest.nodeType !== 3 || !/^\s*-\s+/.test(rest.data)) return;
            rest.data = rest.data.replace(/^\s*-\s+/, '');
            link.closest('h3').classList.add('jp-split');
        });
    }

    function sync() {
        queued = false;
        layoutDetail(window.ApiClient);
        var tab = currentTab();
        var api = window.ApiClient;

        if (tab && api && api.getCurrentUserId() && !tab.querySelector('.jp-hero') && !tab._jpPending) {
            tab._jpPending = true;
            load(api).then(function (items) {
                if (!items.length || !tab.isConnected) return;
                if (hero) hero.destroy();
                hero = new Hero(api, items);
                tab.prepend(hero.node);
                queue();
            }).catch(function (e) {
                console.warn('[jellyprime]', e);
            }).then(function () {
                // Leave the flag set briefly so an empty library is not polled in a loop.
                setTimeout(function () { tab._jpPending = false; }, 5000);
            });
        }
        var on = !!(hero && visible(hero.node));
        if (on && hero.away) hero.refresh();
        if (hero) hero.away = !on;
        root.classList.toggle('jp-hero-on', on);
    }

    function queue() {
        if (queued) return;
        queued = true;
        requestAnimationFrame(sync);
    }

    /* Covers are requested for Jellyfin's stock column counts. The theme shows
       them larger, so ask for a size that matches. Library grids use an <img>;
       rows use data-src, which Jellyfin reads later when the card scrolls in.
       Width comes from the CSS variables because rows are filled while hidden. */
    var COVERS = '.card img[src*="fillWidth="], .card [data-src*="fillWidth="]';

    function sharpen(node) {
        var card = node.closest('.layout-desktop .card:not(.personCard)');
        if (!card || !root.classList.contains('layout-desktop')) return;
        var attr = node.hasAttribute('data-src') ? 'data-src' : 'src';
        var url = node.getAttribute(attr) || '';
        var size = /fillHeight=(\d+)&fillWidth=(\d+)/.exec(url);
        if (!size) return;
        var wide = /backdropCard/i.test(card.className);
        var cols = parseFloat(getComputedStyle(root).getPropertyValue(wide ? '--jp-cols-wide' : '--jp-cols'));
        if (!cols) return;
        var need = window.innerWidth * 0.934 / cols * Math.min(window.devicePixelRatio || 1, 2);
        var width = Math.min(Math.ceil(need / 100) * 100, 1000);
        if (width <= size[2] * 1.1) return;
        node.setAttribute(attr, url.replace(size[0], 'fillHeight=' + Math.round(width * size[1] / size[2]) + '&fillWidth=' + width));
    }

    // Jellyfin starts subtitles on the third line from the bottom. Use the second,
    // once per user and browser, so a position chosen in Settings always wins.
    function lowerSubtitles() {
        try {
            var user = window.ApiClient && window.ApiClient.getCurrentUserId();
            if (!user || localStorage.getItem(user + '-jp-subtitles')) return;
            var key = user + '-localplayersubtitleappearance3';
            var saved = JSON.parse(localStorage.getItem(key) || '{}');
            if (saved.verticalPosition === undefined || Number(saved.verticalPosition) === -3) {
                saved.verticalPosition = -2;
                localStorage.setItem(key, JSON.stringify(saved));
            }
            localStorage.setItem(user + '-jp-subtitles', '1');
        } catch (e) { /* storage unavailable: keep Jellyfin's default */ }
    }

    new MutationObserver(function (changes) {
        changes.forEach(function (change) {
            change.addedNodes.forEach(function (node) {
                if (node.nodeType !== 1) return;
                if (node.matches(COVERS)) sharpen(node);
                if (node.firstElementChild) node.querySelectorAll(COVERS).forEach(sharpen);
            });
        });
        splitTitle();
        document.querySelectorAll('.detailLogo').forEach(function (n) { if (!n._jpLogo) watchDetailLogo(n); });
        queue();
    }).observe(document.body, { childList: true, subtree: true });
    ['viewshow', 'viewhide', 'visibilitychange'].forEach(function (e) { document.addEventListener(e, queue); });
    document.addEventListener('viewbeforeshow', pageSwap, true);
    document.addEventListener('viewshow', lowerSubtitles);
    window.addEventListener('hashchange', function () {
        var hash = location.hash;
        // In case a page is ever shown without the event above.
        setTimeout(function () { if (location.hash === hash && shownHash !== hash) pageSwap(); }, 600);
        queue();
    });
    root.classList.add('jp-js');
    lowerSubtitles();
    queue();
})();
