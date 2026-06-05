import { describe, expect, it } from 'vitest';
import {
  analyzeBookingCollectionState,
  applyVoiceEndCallFlag,
  applyVoiceSpeakBookingGuard,
  buildAutoBookingNotes,
  buildBookingCompletionGuidance,
  buildMissingFieldsPrompt,
  buildNextBookingQuestion,
  extractBookingFactsFromText,
  isPrematureBookingCloseMessage,
  noteAddsNewBookingField,
  sanitizeVoiceSpeakForBooking,
  shouldForceVoiceEndCall,
} from './voice-conversation.js';

describe('voice-conversation', () => {
  it('detects missing fields when caller only states booking intent', () => {
    const state = analyzeBookingCollectionState(
      '1. Caller wants to make a reservation',
      "Hello, I'd like to make a reservation please"
    );
    expect(state.readyToValidate).toBe(false);
    expect(state.missingFields).toEqual(['party_size', 'datetime', 'customer_name']);
  });

  it('builds intake prompt that forbids anything else while fields missing', () => {
    const state = analyzeBookingCollectionState('', 'I want to book a table');
    const prompt = buildMissingFieldsPrompt(state);
    expect(prompt).toContain('still missing');
    expect(prompt).toContain('Forbidden');
    expect(prompt).toContain('anything else');
  });

  it('detects collected fields from notes and prompt', () => {
    const state = analyzeBookingCollectionState(
      '1. Party of 4\n2. Friday at 7pm',
      'My name is Alice'
    );
    expect(state.hasPartySize).toBe(true);
    expect(state.hasDatetime).toBe(true);
    expect(state.hasCustomerName).toBe(true);
    expect(state.readyToValidate).toBe(true);
  });

  it('replaces premature close phrases with next booking question', () => {
    const state = analyzeBookingCollectionState('1. Wants reservation', 'book a table');
    const sanitized = sanitizeVoiceSpeakForBooking(
      'I have that noted, is there anything else I can help you with?',
      state
    );
    expect(isPrematureBookingCloseMessage('anything else I can help you with?')).toBe(true);
    expect(sanitized).toContain('How many people');
    expect(sanitized).not.toContain('anything else');
  });

  it('builds booking completion guidance when validate and voice speak are attached', () => {
    const guidance = buildBookingCompletionGuidance({
      hasValidateBooking: true,
      hasConfirmBooking: true,
      hasVoiceSpeak: true,
    });
    expect(guidance).toContain('Do NOT ask "Is there anything else');
  });

  it('forces end call after booking confirm in trace', () => {
    expect(
      shouldForceVoiceEndCall([{ output: { confirmed: true, confirmationId: 'BK-1' } }])
    ).toBe(true);
  });

  it('patches voice speak output and blocks endCall when booking incomplete', () => {
    const state = analyzeBookingCollectionState('', 'reservation please');
    const patched = applyVoiceSpeakBookingGuard(
      { speakText: 'Anything else I can help with?', endCall: true },
      state,
      false
    );
    expect(patched?.speakText).toContain('How many people');
    expect(patched?.endCall).toBe(false);
  });

  it('keeps endCall when booking was confirmed in the same turn', () => {
    const state = analyzeBookingCollectionState('', 'reservation please');
    const patched = applyVoiceSpeakBookingGuard(
      { speakText: 'Your table is booked. Goodbye!', endCall: false },
      state,
      true
    );
    expect(patched?.endCall).toBe(true);
  });

  it('patches voice speak output with endCall flag when confirmed', () => {
    expect(applyVoiceEndCallFlag({ speakText: 'Goodbye', endCall: false }, true)).toEqual({
      speakText: 'Goodbye',
      endCall: true,
    });
  });

  it('asks for datetime when party size is known', () => {
    const state = analyzeBookingCollectionState('1. Party of 2', 'table for two');
    expect(buildNextBookingQuestion(state)).toContain('date and time');
  });

  it('extracts multiple booking facts from one utterance', () => {
    const facts = extractBookingFactsFromText(
      'I want to book a reservation for 5 people at 10 pm today'
    );
    expect(facts.partySize).toBe('5');
    expect(facts.datetime?.toLowerCase()).toContain('10 pm');
    expect(facts.datetime?.toLowerCase()).toContain('today');
  });

  it('builds separate auto notes for each new booking field', () => {
    const notes = buildAutoBookingNotes(
      'Reservation for 5 people at 10 pm today',
      ''
    );
    expect(notes).toEqual(['Party size: 5', 'Date/time: 10 pm today']);
  });

  it('skips auto notes for fields already in the call log', () => {
    const notes = buildAutoBookingNotes(
      'at 10 pm today',
      '1. Party size: 5'
    );
    expect(notes).toEqual(['Date/time: 10 pm today']);
  });

  it('detects when a note would not add a new booking field', () => {
    expect(noteAddsNewBookingField('Party size: 5', '1. Party size: 5')).toBe(false);
    expect(noteAddsNewBookingField('10 pm tonight', '1. Party size: 5')).toBe(true);
  });
});
