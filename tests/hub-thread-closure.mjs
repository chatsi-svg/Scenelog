import test from 'node:test';
import assert from 'node:assert/strict';
import { buildAdvancedQuestions } from '../src/world/advanced-library.js';
import { buildInjection, genreNpcPrompt } from '../src/injection/assemble.js';
import { coordinateActionBudget } from '../src/scene/coordinator.js';

test('advanced event questions expose retire so dropped threads can close cleanly', () => {
    const questions = buildAdvancedQuestions({
        preferences: { advancedEnabled: true, advancedElements: ['social', 'intrigue'] },
        hasEvent: true,
        eventTitle: 'Test Event',
        eventElement: 'social',
    });
    assert.ok(questions.advanced_route?.criteria?.retire, 'advanced_route must include retire');
    assert.match(questions.advanced_route.criteria.retire, /latest USER input clearly cuts off|declines/i);
});

test('retire routes emit concise closure directives without dragging out dropped NPC or event threads', () => {
    const settings = { worldDirection: 'natural', relationshipDirection: 'dynamic', progressionMode: 'natural', advancedEnabled: true, characterBehaviorMode: 'default' };
    const eventClosure = buildInjection({
        settings,
        decisions: { event_route: 'retire', advanced_route: 'none', npc_route: 'none', primary_focus: 'direct', direct_execution: 'yes' },
    });
    assert.match(eventClosure, /<EVENT_CLOSURE>[\s\S]*close naturally here[\s\S]*<\/EVENT_CLOSURE>/);

    const advClosure = buildInjection({
        settings,
        decisions: { event_route: 'none', advanced_route: 'retire', npc_route: 'retire', primary_focus: 'direct', direct_execution: 'yes' },
    });
    assert.match(advClosure, /<EVENT_CLOSURE>/);
    assert.match(advClosure, /<NPC_CLOSURE>[\s\S]*end naturally here[\s\S]*<\/NPC_CLOSURE>/);

    const returnPrompt = genreNpcPrompt({ mode: 'natural', role: 'neighbor', aim: 'ask a favor', status: 'active' }, 'reuse');
    assert.match(returnPrompt, /do not pull them back into a topic the user already closed or left/i);
});

test('absent NPC reuse is blocked when NPC module is outside action budget', () => {
    const rec = { preferences: { progressionMode: 'natural', eventChance: 35, appearanceChance: 30 }, progressionState: { turnsSinceMeaningfulProgress: 0 }, deferredRoutes: {} };
    const details = {
        primary_focus: { effective: 'direct' },
        npc_presence: { effective: 'none' },
        npc_route: { effective: 'reuse' },
    };
    const decisions = {
        primary_focus: 'direct',
        npc_presence: 'none',
        npc_route: 'reuse',
        event_route: 'none',
        advanced_route: 'none',
        villain_route: 'none',
    };
    coordinateActionBudget(rec, details, decisions, { npcProfile: { role: 'neighbor', status: 'active' } });
    assert.equal(decisions.npc_route, 'none', 'absent NPC must not bypass action budget via reuse');

    const ghostDecisions = {
        primary_focus: 'npc',
        npc_presence: 'unclear',
        npc_route: 'reuse',
        event_route: 'none',
        advanced_route: 'none',
        villain_route: 'none',
    };
    coordinateActionBudget(rec, { ...details, npc_presence: { effective: 'unclear' }, primary_focus: { effective: 'npc' } }, ghostDecisions, {});
    assert.equal(ghostDecisions.npc_route, 'none', 'absent NPC without stored profile cannot force reuse via primary_focus=npc');

    const activeDecisions = {
        primary_focus: 'npc',
        npc_presence: 'present',
        npc_route: 'reuse',
        event_route: 'none',
        advanced_route: 'none',
        villain_route: 'none',
    };
    coordinateActionBudget(rec, { ...details, npc_presence: { effective: 'present' }, primary_focus: { effective: 'npc' } }, activeDecisions, { npcProfile: { role: 'neighbor', status: 'active' } });
    assert.equal(activeDecisions.npc_route, 'reuse', 'present NPC with stored profile keeps reuse');
});
