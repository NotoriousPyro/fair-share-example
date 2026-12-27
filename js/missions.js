/* Real Car — hospital arrival and starter quests.
 * Owns card 5, marker/target state, stop triggers, offer/pass screens and
 * the ambulance route. The app and intro player own cards 1-4 and state changes.
 * questsCompleted is added to save defaults at script load so completion flags
 * survive reloads. Intro seen is marked only at hospital arrival.
 * Classic script; THREE and DOM are touched only inside functions.
 */
window.RC = window.RC || {};

if (RC.save && RC.save.defaults && !RC.save.defaults.questsCompleted) {
  RC.save.defaults.questsCompleted = {};
}

RC.missions = (function () {
  'use strict';

  var group = null;
  var markers = {};
  var markerTime = 0;
  var mode = 'stop';
  var activeQuest = null;
  var modal = null;
  var modalEl = null;
  var modalTitle = null;
  var modalGiver = null;
  var modalText = null;
  var modalButton = null;
  var modalAction = null;
  var currentPoi = null;
  var currentMarker = null;
  var objective = '';
  var offerArmed = {};
  var lastCarState = null;
  var progress = null;
  var ambulanceState = null;
  var api = null;

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  }

  function saveData() {
    var data = RC.save && typeof RC.save.load === 'function' ? RC.save.load() : {};
    if (!data.questsCompleted) data.questsCompleted = {};
    return data;
  }

  function poi(id) {
    return RC.data.pois[id];
  }

  function distance(a, b) {
    var dx = a.x - b.x;
    var dz = a.z - b.z;
    return Math.sqrt(dx * dx + dz * dz);
  }

  function inside(point, place) {
    return point && place && distance(point, place) <= place.radius;
  }

  function slow(carState) {
    return Math.abs(carState.speed) * 3.6 < RC.data.pois.questMarkers.belowKmh;
  }

  function setObjective(text) {
    objective = text || '';
    if (api) {
      api.objective = objective;
      api.currentObjective = objective;
    }
    if (RC.hud && typeof RC.hud.setObjective === 'function') {
      RC.hud.setObjective(objective);
    }
    var panel = document.getElementById('objective');
    if (panel) panel.style.display = objective ? '' : 'none';
  }

  function setCurrentMarker(id) {
    var place = id ? poi(id) : null;
    currentPoi = id || null;
    currentMarker = place ? {
      x: place.x,
      z: place.z,
      radius: place.radius,
      poi: id
    } : null;
    if (api) {
      api.currentMarker = currentMarker;
      api.marker = currentMarker;
    }
    if (RC.hud) {
      if (place && typeof RC.hud.setTarget === 'function') {
        RC.hud.setTarget(place.x, place.z);
      } else if (!place && typeof RC.hud.clearTarget === 'function') {
        RC.hud.clearTarget();
      }
    }
  }

  function markerFor(id) {
    if (markers[id]) return markers[id];
    var place = poi(id);
    var marker = RC.models.street.markerRing();
    marker.name = 'marker-' + id;
    marker.position.set(place.x, 0, place.z);
    marker.visible = false;
    group.add(marker);
    markers[id] = marker;
    return marker;
  }

  function showOnly(ids) {
    Object.keys(markers).forEach(function (id) {
      markers[id].visible = false;
    });
    ids.forEach(function (id) {
      markerFor(id).visible = true;
    });
  }

  function giverIds() {
    return RC.data.pois.questMarkers.initialGivers;
  }

  function updateGiverTarget(carState) {
    if (!carState) return;
    var ids = giverIds();
    var nearest = null;
    var best = Infinity;
    ids.forEach(function (id) {
      var d = distance(carState.pos, poi(id));
      if (d < best) {
        best = d;
        nearest = id;
      }
    });
    if (nearest !== currentPoi) setCurrentMarker(nearest);
  }

  function updateMarkers(dt) {
    markerTime += dt;
    var scale = 1 + Math.sin(markerTime * 3) * 0.05;
    Object.keys(markers).forEach(function (id) {
      if (markers[id].visible) markers[id].scale.setScalar(scale);
    });
  }

  function disposeObject(object) {
    object.traverse(function (child) {
      if (child.geometry) child.geometry.dispose();
      if (!child.material) return;
      var materials = Array.isArray(child.material) ? child.material : [child.material];
      materials.forEach(function (material) {
        if (material.map) material.map.dispose();
        material.dispose();
      });
    });
  }

  function ensureModal() {
    if (modalEl) return;
    modalEl = el('div', 'overlay mission-modal');
    modalEl.id = 'mission-modal';
    modalEl.style.display = 'none';
    var box = el('div', 'menu-box');
    modalTitle = el('h1', 'title');
    modalGiver = el('p', 'subtitle');
    modalText = el('p', 'subtitle');
    modalButton = el('button', 'big-btn', 'Continue');
    modalButton.id = 'mission-modal-button';
    modalButton.type = 'button';
    modalButton.addEventListener('click', function () {
      if (RC.audio) {
        RC.audio.init();
        RC.audio.click();
      }
      if (modalAction) modalAction();
    });
    box.appendChild(modalTitle);
    box.appendChild(modalGiver);
    box.appendChild(modalText);
    box.appendChild(modalButton);
    if (window.innerWidth <= 760) box.style.marginTop = '120px';
    modalEl.appendChild(box);
    document.body.appendChild(modalEl);
  }

  function showModal(kind, quest, title, giver, text, button, action) {
    ensureModal();
    modal = { kind: kind, quest: quest || null };
    modalAction = action;
    modalEl.setAttribute('data-kind', kind);
    modalEl.setAttribute('data-quest', quest ? quest.id : '');
    modalTitle.textContent = title;
    modalGiver.textContent = giver || '';
    modalGiver.style.display = giver ? 'block' : 'none';
    modalText.textContent = text;
    modalButton.textContent = button;
    modalEl.style.display = 'flex';
  }

  function hideModal() {
    if (modalEl) modalEl.style.display = 'none';
    modal = null;
    modalAction = null;
  }

  function questByGiver(id) {
    var quests = RC.data.missions.quests;
    for (var i = 0; i < quests.length; i++) {
      if (quests[i].giver === id) return quests[i];
    }
    return null;
  }

  function stopAmbulance() {
    if (!ambulanceState) return;
    group.remove(ambulanceState.group);
    disposeObject(ambulanceState.group);
    ambulanceState = null;
  }

  function startAmbulance() {
    stopAmbulance();
    var points = [{ x: poi('hospital').x, z: poi('hospital').z }];
    RC.data.routes.ambulanceRoute.forEach(function (id) {
      var node = RC.data.graph.nodes[id];
      points.push({ x: node.x, z: node.z });
    });
    points.push({ x: poi('clinic').x, z: poi('clinic').z });
    var model = RC.models.vehicles.ambulance();
    model.name = 'mission-ambulance';
    model.position.set(points[0].x, 0, points[0].z);
    group.add(model);
    ambulanceState = {
      group: model,
      points: points,
      segment: 0,
      waiting: false,
      waitAtNextTurn: false,
      complete: false
    };
    updateAmbulance(0, lastCarState);
  }

  function updateAmbulance(dt, carState) {
    var state = ambulanceState;
    if (!state || state.complete) return;
    var position = state.group.position;
    var playerDistance = carState ? distance(carState.pos, position) : 0;
    if (playerDistance <= 60) {
      state.waiting = false;
      state.waitAtNextTurn = false;
    } else {
      state.waitAtNextTurn = true;
    }
    if (state.waiting || !carState) return;
    var target = state.points[state.segment + 1];
    if (!target) {
      state.complete = true;
      return;
    }
    var dx = target.x - position.x;
    var dz = target.z - position.z;
    var length = Math.sqrt(dx * dx + dz * dz);
    if (length > 0.001) {
      var step = Math.min(8 * dt, length);
      position.x += dx / length * step;
      position.z += dz / length * step;
      state.group.rotation.y = Math.atan2(-dx, -dz);
      if (step >= length - 0.001) {
        position.x = target.x;
        position.z = target.z;
        state.segment++;
        if (state.segment >= state.points.length - 1) {
          state.complete = true;
        } else if (state.waitAtNextTurn || distance(carState.pos, position) > 60) {
          state.waiting = true;
          state.waitAtNextTurn = false;
        }
      }
    }
  }

  function showOffer(quest) {
    setCurrentMarker(quest.giver);
    showModal('offer', quest, quest.title, quest.giverName, quest.objectiveText,
      'Start mission', function () { startQuest(quest); });
  }

  function startQuest(quest) {
    hideModal();
    activeQuest = quest;
    showOnly([quest.destination]);
    setCurrentMarker(quest.destination);
    setObjective(quest.objectiveText);
    if (quest.id === 'ambulanceEscort') startAmbulance();
  }

  function completeQuest(quest) {
    if (modal) return;
    progress = saveData();
    progress.questsCompleted[quest.id] = true;
    if (RC.save && typeof RC.save.save === 'function') RC.save.save();
    setObjective('');
    if (ambulanceState) {
      ambulanceState.waiting = true;
      ambulanceState.complete = true;
    }
    showModal('pass', quest, quest.title, '', quest.successText,
      'Continue', function () { finishQuest(quest); });
  }

  function finishQuest() {
    hideModal();
    stopAmbulance();
    activeQuest = null;
    mode = 'free';
    showOnly(giverIds());
    setObjective('');
    updateGiverTarget(lastCarState);
  }

  function arriveHospital() {
    if (mode !== 'intro') return;
    mode = 'card5';
    offerArmed[RC.data.missions.intro.target] = false;
    if (RC.save && typeof RC.save.markIntroSeen === 'function') {
      RC.save.markIntroSeen();
    }
    var card = RC.data.missions.intro.cards[4];
    setObjective('');
    showModal('introPass', null, card.title, '', card.text,
      'Continue', finishIntro);
  }

  function finishIntro() {
    hideModal();
    mode = 'free';
    showOnly(giverIds());
    setObjective('');
    updateGiverTarget(lastCarState);
  }

  function init(scene) {
    if (group) return;
    group = new THREE.Group();
    group.name = 'mission-markers';
    group.visible = false;
    scene.add(group);
    progress = saveData();
  }

  function startRound() {
    stopAmbulance();
    hideModal();
    progress = saveData();
    activeQuest = null;
    lastCarState = null;
    offerArmed = {};
    giverIds().forEach(function (id) { offerArmed[id] = true; });
    mode = progress.introSeen ? 'free' : 'intro';
    group.visible = true;
    if (mode === 'intro') {
      showOnly(['hospital']);
      setCurrentMarker('hospital');
      setObjective(RC.data.missions.intro.cards[3].text);
    } else {
      showOnly(giverIds());
      setCurrentMarker(null);
      setObjective('');
    }
  }

  function stopRound() {
    mode = 'stop';
    activeQuest = null;
    stopAmbulance();
    hideModal();
    showOnly([]);
    setCurrentMarker(null);
    setObjective('');
    if (group) group.visible = false;
  }

  function update(dt, carState) {
    if (mode === 'stop' || !carState) return;
    lastCarState = carState;
    updateMarkers(dt);
    if (modal) {
      carState.speed = 0;
      return;
    }
    if (mode === 'intro') {
      if (inside(carState.pos, poi('hospital')) && slow(carState)) arriveHospital();
      return;
    }
    if (mode !== 'free') return;
    if (activeQuest) {
      if (activeQuest.id === 'ambulanceEscort') {
        updateAmbulance(dt, carState);
        if (ambulanceState && inside(carState.pos, poi('clinic')) &&
            inside(ambulanceState.group.position, poi('clinic')) && slow(carState)) {
          completeQuest(activeQuest);
        }
      } else if (inside(carState.pos, poi(activeQuest.destination)) && slow(carState)) {
        completeQuest(activeQuest);
      }
      return;
    }

    updateGiverTarget(carState);
    var ids = giverIds();
    for (var i = 0; i < ids.length; i++) {
      var id = ids[i];
      var place = poi(id);
      var d = distance(carState.pos, place);
      if (d > place.radius) {
        offerArmed[id] = true;
        continue;
      }
      if (offerArmed[id] && slow(carState)) {
        var quest = questByGiver(id);
        if (quest) {
          offerArmed[id] = false;
          showOffer(quest);
          break;
        }
      }
    }
  }

  api = {
    init: init,
    startRound: startRound,
    stopRound: stopRound,
    update: update,
    getMarker: function () { return currentMarker; },
    getObjective: function () { return objective; },
    isActive: function () { return mode !== 'stop' && !!currentMarker; },
    currentMarker: null,
    marker: null,
    currentObjective: '',
    objective: ''
  };
  return api;
})();
