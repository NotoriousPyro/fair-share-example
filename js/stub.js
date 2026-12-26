/* Stub of the Meal Planner model, so the page (js/app.js) runs alone.
   Implements the same MP.meals / MP.store contract as the real model
   (js/data.js + js/store.js, see the plan's "Contract" section), with
   3 fake meals. The joining task deletes this file and loads the real
   model instead. The stub keeps its own localStorage key so no fake
   meal ids ever leak into the real model's saved state. */
window.MP = window.MP || {};

(function () {
  'use strict';

  function norm(word) {
    return String(word).toLowerCase().replace(/s$/, '');
  }

  function matches(meal, like) {
    var w = norm(like);
    if (!w) return false;
    var i;
    for (i = 0; i < meal.tags.length; i++) {
      if (norm(meal.tags[i]).indexOf(w) !== -1) return true;
    }
    for (i = 0; i < meal.ingredients.length; i++) {
      if (norm(meal.ingredients[i].name).indexOf(w) !== -1) return true;
    }
    return false;
  }

  var meals = [
    {
      id: 'fake-1', name: 'Fake Pancakes', type: 'breakfast',
      ingredients: [
        { name: 'flour', amount: 200, unit: 'g' },
        { name: 'milk', amount: 300, unit: 'ml' },
        { name: 'eggs', amount: 2, unit: 'pcs' }
      ],
      tags: ['pancake', 'sweet', 'egg']
    },
    {
      id: 'fake-2', name: 'Fake Sandwich', type: 'lunch',
      ingredients: [
        { name: 'bread', amount: 4, unit: 'slices' },
        { name: 'cheese', amount: 100, unit: 'g' },
        { name: 'eggs', amount: 1, unit: 'pcs' }
      ],
      tags: ['sandwich', 'cheese', 'egg']
    },
    {
      id: 'fake-3', name: 'Fake Stew', type: 'dinner',
      ingredients: [
        { name: 'potatoes', amount: 500, unit: 'g' },
        { name: 'carrots', amount: 3, unit: 'pcs' },
        { name: 'beef', amount: 400, unit: 'g' }
      ],
      tags: ['stew', 'beef', 'potato']
    }
  ];

  meals.suggest = function (likes, type, count, excludeIds) {
    var excluded = excludeIds || [];
    var liked = likes || [];
    return meals
      .filter(function (m) { return m.type === type && excluded.indexOf(m.id) === -1; })
      .map(function (m) {
        var score = 0;
        liked.forEach(function (l) { if (matches(m, l)) score += 1; });
        return { meal: m, score: score };
      })
      .sort(function (a, b) {
        if (b.score !== a.score) return b.score - a.score;
        if (a.meal.name !== b.meal.name) return a.meal.name < b.meal.name ? -1 : 1;
        return 0;
      })
      .slice(0, count)
      .map(function (r) { return r.meal; });
  };

  meals.shoppingList = function (mealIds) {
    var lines = {};
    mealIds.forEach(function (id) {
      var meal = null;
      for (var i = 0; i < meals.length; i++) {
        if (meals[i].id === id) meal = meals[i];
      }
      if (!meal) return;
      meal.ingredients.forEach(function (ing) {
        var key = ing.name.toLowerCase() + '|' + ing.unit;
        if (!lines[key]) lines[key] = { name: ing.name, amount: 0, unit: ing.unit };
        lines[key].amount += ing.amount;
      });
    });
    return Object.keys(lines).map(function (k) { return lines[k]; })
      .sort(function (a, b) {
        if (a.name !== b.name) return a.name < b.name ? -1 : 1;
        if (a.unit !== b.unit) return a.unit < b.unit ? -1 : 1;
        return 0;
      });
  };

  MP.meals = meals;

  var KEY = 'meal-planner-stub';
  var SLOT_RE = /^d(\d)-(breakfast|lunch|dinner)$/;

  function defaultState() {
    return {
      likes: [],
      schedule: { days: [1, 2, 3, 4, 5, 6, 7], types: ['breakfast', 'lunch', 'dinner'] },
      slots: {}
    };
  }

  function load() {
    try {
      var raw = localStorage.getItem(KEY);
      if (!raw) return defaultState();
      var s = JSON.parse(raw);
      var d = defaultState();
      if (!Array.isArray(s.likes)) s.likes = d.likes;
      if (!s.schedule || !Array.isArray(s.schedule.days) || !Array.isArray(s.schedule.types)) {
        s.schedule = d.schedule;
      }
      if (!s.slots || typeof s.slots !== 'object') s.slots = {};
      return s;
    } catch (e) {
      return defaultState();
    }
  }

  function save(state) {
    try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) {}
  }

  function findMeal(id) {
    for (var i = 0; i < meals.length; i++) {
      if (meals[i].id === id) return meals[i];
    }
    return null;
  }

  function pickSuggestion(state, slotId, rejected) {
    var m = SLOT_RE.exec(slotId);
    if (!m) return null;
    var found = meals.suggest(state.likes, m[2], 1, rejected || []);
    return found.length ? found[0] : null;
  }

  MP.store = {
    get: function () {
      return load();
    },

    setLikes: function (likes) {
      var s = load();
      s.likes = likes.slice();
      save(s);
    },

    setSchedule: function (schedule) {
      var s = load();
      s.schedule = { days: schedule.days.slice(), types: schedule.types.slice() };
      // Slots that no longer exist are dropped; the rest keep their meals.
      Object.keys(s.slots).forEach(function (slotId) {
        var m = SLOT_RE.exec(slotId);
        var day = m ? Number(m[1]) : 0;
        var type = m ? m[2] : '';
        if (s.schedule.days.indexOf(day) === -1 || s.schedule.types.indexOf(type) === -1) {
          delete s.slots[slotId];
        }
      });
      save(s);
    },

    suggestion: function (slotId) {
      var s = load();
      var slot = s.slots[slotId];
      if (slot && slot.mealId) {
        var remembered = findMeal(slot.mealId);
        if (remembered) return remembered;
      }
      var meal = pickSuggestion(s, slotId, slot ? slot.rejected : []);
      if (!meal) return null;
      s.slots[slotId] = {
        status: 'suggested',
        mealId: meal.id,
        rejected: slot && slot.rejected ? slot.rejected : []
      };
      save(s);
      return meal;
    },

    choose: function (slotId) {
      var s = load();
      var slot = s.slots[slotId];
      if (!slot || !slot.mealId) {
        var meal = pickSuggestion(s, slotId, slot ? slot.rejected : []);
        if (!meal) return;
        slot = { status: 'suggested', mealId: meal.id, rejected: slot && slot.rejected ? slot.rejected : [] };
        s.slots[slotId] = slot;
      }
      slot.status = 'chosen';
      save(s);
    },

    newIdea: function (slotId) {
      var s = load();
      var slot = s.slots[slotId] || { status: 'suggested', mealId: null, rejected: [] };
      var rejected = (slot.rejected || []).slice();
      if (slot.mealId && rejected.indexOf(slot.mealId) === -1) rejected.push(slot.mealId);
      var meal = pickSuggestion(s, slotId, rejected);
      s.slots[slotId] = { status: 'suggested', mealId: meal ? meal.id : null, rejected: rejected };
      save(s);
      return meal; // null when no unused meal is left
    },

    skip: function (slotId) {
      var s = load();
      var slot = s.slots[slotId];
      if (!slot) return;
      slot.status = 'skipped';
      save(s);
    },

    unskip: function (slotId) {
      var s = load();
      var slot = s.slots[slotId];
      if (!slot) return;
      slot.status = 'suggested';
      save(s);
    },

    chosenMeals: function () {
      var s = load();
      var out = [];
      Object.keys(s.slots).forEach(function (slotId) {
        var slot = s.slots[slotId];
        if (slot.status === 'chosen' && slot.mealId) {
          var meal = findMeal(slot.mealId);
          if (meal) out.push(meal);
        }
      });
      return out;
    }
  };
})();
