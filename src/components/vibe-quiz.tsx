import { supabase } from '@/lib/supabase';
import { Bar, Btn, C, Cloud, IconCircle, Loader, PopIn, Sky, Steps, T, vibeColors } from '@/lib/ui';
import { Ionicons } from '@expo/vector-icons';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

type Category = 'Nature' | 'Food' | 'Culture' | 'Adventure';
type Question = {
  question_id: number;
  question_text: string;
  option_nature: string;
  option_food: string;
  option_culture: string;
  option_adventure: string;
};
type Option = { category: Category; text: string };

const ORDER: Category[] = ['Nature', 'Food', 'Culture', 'Adventure'];
// Saved in quiz_answers.answer: 1 = Nature, 2 = Food, 3 = Culture, 4 = Adventure
const ANSWER_CODE: Record<Category, number> = { Nature: 1, Food: 2, Culture: 3, Adventure: 4 };
const BAR_COLOR: Record<Category, string> = { Nature: '#84CC16', Food: '#FB7185', Culture: '#A78BFA', Adventure: '#38BDF8' };

const TRAVEL_STYLES: Record<Category, { title: string; emoji: string; desc: string }> = {
  Nature: {
    title: 'Nature Lover',
    emoji: '🌿',
    desc: 'You feel most alive outdoors. Mountains, beaches and quiet green places are your happy place.',
  },
  Food: {
    title: 'Food Explorer',
    emoji: '🍜',
    desc: 'For you, travel is about taste. Street food, local cafes and hidden gems guide your trips.',
  },
  Culture: {
    title: 'Culture Seeker',
    emoji: '🏛️',
    desc: 'You love history, art and local traditions, and enjoy learning the story behind every place.',
  },
  Adventure: {
    title: 'Adventure Seeker',
    emoji: '🧗',
    desc: 'You chase thrills and new challenges. Anything that gets your heart racing is your kind of trip.',
  },
};

// Build the 4 options for a question, in random order so position doesn't matter
const buildOptions = (q: Question): Option[] =>
  (
    [
      { category: 'Nature', text: q.option_nature },
      { category: 'Food', text: q.option_food },
      { category: 'Culture', text: q.option_culture },
      { category: 'Adventure', text: q.option_adventure },
    ] as Option[]
  ).sort(() => Math.random() - 0.5);

export default function VibeQuiz({ onDone }: { onDone: () => void }) {
  const insets = useSafeAreaInsets();
  const [questions, setQuestions] = useState<Question[]>([]);
  const [options, setOptions] = useState<Option[][]>([]);
  const [loaded, setLoaded] = useState(false);
  const [index, setIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<number, Category>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<{ scores: Record<Category, number>; top: Category } | null>(null);

  useEffect(() => {
    supabase
      .from('quiz_questions')
      .select('*')
      .order('question_order')
      .then(({ data, error }) => {
        if (error) setError(error.message);
        else {
          const qs = (data ?? []) as Question[];
          setQuestions(qs);
          setOptions(qs.map(buildOptions));
        }
        setLoaded(true);
      });
  }, []);

  const finish = async (final: Record<number, Category>) => {
    setSaving(true);
    setError('');

    // Score: % of answers that picked each vibe
    const scores = { Nature: 0, Food: 0, Culture: 0, Adventure: 0 } as Record<Category, number>;
    for (const cat of ORDER) {
      const picked = questions.filter((q) => final[q.question_id] === cat).length;
      scores[cat] = Math.round((picked / questions.length) * 100);
    }
    const top = ORDER.reduce((best, c) => (scores[c] > scores[best] ? c : best), ORDER[0]);

    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;
    const now = new Date().toISOString();

    const { error: e1 } = await supabase.from('quiz_answers').upsert(
      questions.map((q) => ({
        user_id: user.id,
        question_id: q.question_id,
        answer: ANSWER_CODE[final[q.question_id]],
        answered_at: now,
      })),
      { onConflict: 'user_id,question_id' }
    );

    const { error: e2 } = await supabase.from('vibe_quizzes').upsert(
      {
        user_id: user.id,
        nature_score: scores.Nature,
        food_score: scores.Food,
        culture_score: scores.Culture,
        adventure_score: scores.Adventure,
        travel_style: TRAVEL_STYLES[top].title,
        completed_at: now,
      },
      { onConflict: 'user_id' }
    );

    await supabase.from('users').update({ travel_style: TRAVEL_STYLES[top].title }).eq('user_id', user.id);

    setSaving(false);
    if (e1 || e2) {
      setError((e1 || e2)!.message);
      return;
    }
    setResult({ scores, top });
  };

  const choose = (category: Category) => {
    const q = questions[index];
    const updated = { ...answers, [q.question_id]: category };
    setAnswers(updated);
    if (index < questions.length - 1) setIndex(index + 1);
    else finish(updated);
  };

  if (!loaded || saving) return <Loader text={saving ? 'Finding your travel vibe...' : ''} />;

  if (error || questions.length === 0) {
    return (
      <View style={[st.screen, { justifyContent: 'center', padding: 24 }]}>
        <IconCircle name="alert-circle-outline" color="#B42318" bg={C.dangerSoft} />
        <T color="#B42318" center style={{ marginTop: 16 }}>
          {error || 'No quiz questions found. Please add them in Supabase.'}
        </T>
      </View>
    );
  }

  // ---------- Result page ----------
  if (result) {
    const style = TRAVEL_STYLES[result.top];
    return (
      <ScrollView style={st.screen} contentContainerStyle={{ paddingBottom: insets.bottom + 40 }} showsVerticalScrollIndicator={false}>
        <Sky style={{ paddingTop: insets.top + 60, paddingBottom: 60, paddingHorizontal: 24, alignItems: 'center', borderBottomLeftRadius: 40, borderBottomRightRadius: 40 }}>
          <Cloud top={insets.top + 30} size={50} />
          <T color={C.muted}>Your travel vibe is</T>
          <PopIn delay={150}>
            <View style={st.emojiCircle}><Text style={{ fontSize: 56 }}>{style.emoji}</Text></View>
          </PopIn>
          <PopIn delay={300}>
            <T size={30} bold color={C.primary} center style={{ marginTop: 14 }}>{style.title}</T>
            <T center style={{ marginTop: 8, lineHeight: 22 }}>{style.desc}</T>
          </PopIn>
        </Sky>

        <PopIn delay={450} style={{ paddingHorizontal: 24, marginTop: -30 }}>
          <View style={st.card}>
            <T size={17} bold>Your travel mix</T>
            {ORDER.map((cat, i) => (
              <View key={cat} style={{ marginTop: 16 }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 6 }}>
                  <T>{TRAVEL_STYLES[cat].emoji}  {cat}</T>
                  <T bold color={vibeColors[cat.toLowerCase()].text}>{result.scores[cat]}%</T>
                </View>
                <Bar value={result.scores[cat] / 100} color={BAR_COLOR[cat]} delay={600 + i * 150} />
              </View>
            ))}
          </View>
          <Btn title="Continue" onPress={onDone} style={{ marginTop: 22 }} />
        </PopIn>
      </ScrollView>
    );
  }

  // ---------- Question page ----------
  const q = questions[index];
  const selected = answers[q.question_id];

  return (
    <ScrollView
      style={st.screen}
      contentContainerStyle={{ padding: 24, paddingTop: insets.top + 60, paddingBottom: insets.bottom + 40 }}
      showsVerticalScrollIndicator={false}
    >
      <Steps total={5} current={5} />
      <T size={26} bold style={{ marginTop: 22 }}>What's your travel vibe?</T>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 6, marginBottom: 8 }}>
        <T color={C.muted}>Question {index + 1} of {questions.length}</T>
        <T bold color={C.accent}>{Math.round(((index + 1) / questions.length) * 100)}%</T>
      </View>
      <Bar value={(index + 1) / questions.length} color={C.accent} delay={0} />

      <PopIn key={`q-${index}`}>
        <T size={21} bold style={{ marginTop: 28, lineHeight: 29 }}>{q.question_text}</T>
        <T color={C.muted} style={{ marginTop: 4, marginBottom: 18 }}>Pick the one that sounds most like you</T>
      </PopIn>

      <View style={{ gap: 12 }}>
        {options[index].map((opt, i) => {
          const isSelected = selected === opt.category;
          const v = vibeColors[opt.category.toLowerCase()];
          return (
            <PopIn key={`${index}-${opt.category}`} delay={80 + i * 70}>
              <Pressable
                onPress={() => choose(opt.category)}
                style={({ pressed }) => [st.option, isSelected && st.optionSelected, pressed && { transform: [{ scale: 0.97 }] }]}
              >
                <View style={[st.emojiTile, { backgroundColor: v.bg }]}>
                  <Text style={{ fontSize: 24 }}>{TRAVEL_STYLES[opt.category].emoji}</Text>
                </View>
                <T style={{ flex: 1, lineHeight: 21 }} bold={isSelected}>{opt.text}</T>
                {isSelected && <Ionicons name="checkmark-circle" size={22} color={C.primary} />}
              </Pressable>
            </PopIn>
          );
        })}
      </View>

      {index > 0 && (
        <Pressable onPress={() => setIndex(index - 1)} hitSlop={10} style={st.prev}>
          <Ionicons name="arrow-back" size={16} color={C.muted} />
          <T size={14} bold color={C.muted}>Previous question</T>
        </Pressable>
      )}
    </ScrollView>
  );
}

const st = StyleSheet.create({
  screen: { flex: 1, backgroundColor: C.bg },
  option: { flexDirection: 'row', alignItems: 'center', gap: 14, backgroundColor: C.card, borderWidth: 1.5, borderColor: C.border, borderRadius: 20, padding: 14 },
  optionSelected: { borderColor: C.primary, backgroundColor: '#F6F3FF' },
  emojiTile: { width: 50, height: 50, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  emojiCircle: { width: 112, height: 112, borderRadius: 56, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', marginTop: 16 },
  card: { backgroundColor: C.card, borderRadius: 24, borderWidth: 1.5, borderColor: C.border, padding: 20 },
  prev: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'center', marginTop: 26 },
});