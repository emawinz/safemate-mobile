import ConfirmDialog from '@/components/confirm-dialog';
import ReportSheet from '@/components/report-sheet';
import { supabase } from '@/lib/supabase';
import { C, Dots } from '@/lib/ui';
import { Ionicons } from '@expo/vector-icons';
import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Image,
  Keyboard,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

// Colours come from lib/ui.tsx (one place for the whole app)
const COLORS = {
  primary: C.primary,
  primaryLight: C.accentSoft,
  text: C.text,
  muted: C.muted,
  border: C.border,
  danger: C.danger,
  love: '#E11D48',
};

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const GAP = 4;
const COMMENT_MAX = 300;

export type Post = {
  post_id: string;
  image_url: string;
  caption: string | null;
  created_at: string;
  like_count: number;
  comment_count: number;
  liked_by_me: boolean;
};

type Liker = { user_id: string; username: string | null; profile_photo: string | null };

type Comment = {
  comment_id: number;
  user_id: string;
  username: string | null;
  profile_photo: string | null;
  body: string;
  created_at: string;
  can_delete: boolean;
};

const formatDate = (iso: string) => {
  const d = new Date(iso);
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
};

const timeAgo = (iso: string) => {
  const mins = Math.floor((Date.now() - new Date(iso).getTime()) / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days}d`;
  return formatDate(iso);
};

export default function FeedGrid({
  ownerId,
  isOwner = false,
  refreshKey = 0,
  onCount,
}: {
  ownerId: string;
  isOwner?: boolean;
  refreshKey?: number;
  onCount?: (n: number) => void;
}) {
  const insets = useSafeAreaInsets();
  const [posts, setPosts] = useState<Post[]>([]);
  const [loading, setLoading] = useState(true);
  const [width, setWidth] = useState(0);
  const [owner, setOwner] = useState<{ username: string | null; profile_photo: string | null } | null>(null);

  // Full-screen post list (like Instagram): which post to start at
  const [startIndex, setStartIndex] = useState<number | null>(null);
  const listRef = useRef<FlatList<Post>>(null);

  const [commentsId, setCommentsId] = useState<string | null>(null);
  const [likesId, setLikesId] = useState<string | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [optionsFor, setOptionsFor] = useState<Post | null>(null); // the ⋯ menu
  const [reportPost, setReportPost] = useState<Post | null>(null);
  const [deleting, setDeleting] = useState(false);
  const lastTap = useRef<{ id: string; at: number } | null>(null);

  const byId = (id: string | null) => posts.find((p) => p.post_id === id) ?? null;

  const load = async () => {
    setLoading(true);
    const { data, error } = await supabase.rpc('get_moments', { p_owner: ownerId });
    if (error) console.log('Feed error:', error);
    const list = (data ?? []) as Post[];
    setPosts(list);
    onCount?.(list.length);
    setLoading(false);
  };

  useEffect(() => {
    load();
  }, [ownerId, refreshKey]);

  // Name + photo shown on top of each post
  useEffect(() => {
    (async () => {
      const { data } = await supabase.from('users').select('username, profile_photo').eq('user_id', ownerId).maybeSingle();
      setOwner(data ?? null);
    })();
  }, [ownerId]);

  const update = (id: string, change: (p: Post) => Post) =>
    setPosts((list) => list.map((p) => (p.post_id === id ? change(p) : p)));

  const toggleLove = async (p: Post) => {
    // Show the change straight away, then save it
    update(p.post_id, (x) => ({
      ...x,
      liked_by_me: !x.liked_by_me,
      like_count: x.like_count + (x.liked_by_me ? -1 : 1),
    }));
    const { error } = await supabase.rpc('toggle_like', { p_post: p.post_id });
    if (error) {
      update(p.post_id, () => p);
      Alert.alert('Something went wrong', error.message);
    }
  };

  // Double-tap the photo to like (like Instagram)
  const onPhotoTap = (p: Post) => {
    const now = Date.now();
    if (lastTap.current && lastTap.current.id === p.post_id && now - lastTap.current.at < 300) {
      lastTap.current = null;
      if (!p.liked_by_me) toggleLove(p);
    } else {
      lastTap.current = { id: p.post_id, at: now };
    }
  };

  const deletePost = async () => {
    if (!deleteId) return;
    setDeleting(true);
    const { error } = await supabase.rpc('delete_post', { p_post: deleteId });
    setDeleting(false);
    if (error) {
      setDeleteId(null);
      Alert.alert('Could not delete', error.message);
      return;
    }
    const left = posts.filter((p) => p.post_id !== deleteId);
    setDeleteId(null);
    setPosts(left);
    onCount?.(left.length);
    if (left.length === 0) setStartIndex(null); // nothing left to show
  };

  const size = width ? (width - GAP * 2) / 3 : 0;
  const name = owner?.username ?? 'Traveller';

  // ---------- One post in the scrolling list ----------
  // (a plain function, not a component, so photos don't reload on every like)
  const renderPost = (p: Post) => (
    <View style={styles.post}>
      <View style={styles.postHead}>
        {owner?.profile_photo ? (
          <Image source={{ uri: owner.profile_photo }} style={styles.postAvatar} />
        ) : (
          <View style={[styles.postAvatar, styles.commentAvatarEmpty]}>
            <Ionicons name="person" size={14} color={COLORS.muted} />
          </View>
        )}
        <Text style={styles.postName} numberOfLines={1}>
          {name}
        </Text>
        <Pressable onPress={() => setOptionsFor(p)} hitSlop={10}>
          <Ionicons name="ellipsis-horizontal" size={20} color={COLORS.text} />
        </Pressable>
      </View>

      <Pressable onPress={() => onPhotoTap(p)}>
        <Image source={{ uri: p.image_url }} style={styles.postImage} />
      </Pressable>

      <View style={styles.postBody}>
        <View style={styles.actionRow}>
          <Pressable style={styles.actionBtn} onPress={() => toggleLove(p)} hitSlop={{ top: 6, left: 6, right: 6, bottom: 0 }}>
            <Ionicons
              name={p.liked_by_me ? 'heart' : 'heart-outline'}
              size={26}
              color={p.liked_by_me ? COLORS.love : COLORS.text}
            />
          </Pressable>
          <Pressable
            style={styles.actionBtn}
            onPress={() => {
              setLikesId(null);
              setCommentsId(p.post_id);
            }}
            hitSlop={{ top: 6, left: 6, right: 6, bottom: 0 }}
          >
            <Ionicons name="chatbubble-outline" size={23} color={COLORS.text} />
          </Pressable>
        </View>

        {p.like_count > 0 && (
          <Pressable
            onPress={() => {
              setCommentsId(null);
              setLikesId(p.post_id);
            }}
            hitSlop={{ top: 0, left: 0, right: 10, bottom: 4 }}
            style={{ alignSelf: 'flex-start' }}
          >
            <Text style={styles.likesText}>
              {p.like_count} {p.like_count === 1 ? 'like' : 'likes'}
            </Text>
          </Pressable>
        )}

        {p.caption ? (
          <Text style={styles.caption}>
            <Text style={{ fontWeight: '800' }}>{name} </Text>
            {p.caption}
          </Text>
        ) : null}

        {p.comment_count > 0 && (
          <Pressable onPress={() => setCommentsId(p.post_id)}>
            <Text style={styles.viewComments}>
              View {p.comment_count === 1 ? '1 comment' : `all ${p.comment_count} comments`}
            </Text>
          </Pressable>
        )}
        <Text style={styles.date}>{formatDate(p.created_at)}</Text>
      </View>
    </View>
  );

  return (
    <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
      {loading ? (
        <View style={{ marginVertical: 24, alignItems: 'center' }}><Dots /></View>
      ) : posts.length === 0 ? (
        <View style={styles.empty}>
          <Ionicons name="images-outline" size={30} color={COLORS.muted} />
          <Text style={styles.emptyText}>
            {isOwner ? 'No posts yet. Share your first travel photo!' : 'No posts yet.'}
          </Text>
        </View>
      ) : (
        <View style={styles.grid}>
          {size > 0 &&
            posts.map((p, i) => (
              <Pressable key={p.post_id} onPress={() => setStartIndex(i)}>
                <Image source={{ uri: p.image_url }} style={{ width: size, height: size, borderRadius: 14 }} />
                {p.like_count > 0 && (
                  <View style={styles.tileLikes}>
                    <Ionicons name="heart" size={11} color="#FFFFFF" />
                    <Text style={styles.tileLikesText}>{p.like_count}</Text>
                  </View>
                )}
              </Pressable>
            ))}
        </View>
      )}

      {/* ---------- Full-screen posts (scroll up and down like Instagram) ---------- */}
      <Modal
        visible={startIndex !== null}
        animationType="slide"
        onRequestClose={() => setStartIndex(null)}
        statusBarTranslucent
      >
        <View style={{ flex: 1, backgroundColor: '#FFFFFF' }}>
          <View style={[styles.postsHeader, { paddingTop: insets.top + 10 }]}>
            <Pressable onPress={() => setStartIndex(null)} hitSlop={10} style={styles.backBtn}>
              <Ionicons name="arrow-back" size={22} color={COLORS.text} />
            </Pressable>
            <View style={{ flex: 1 }}>
              <Text style={styles.postsSmall}>{name}</Text>
              <Text style={styles.postsTitle}>Posts</Text>
            </View>
          </View>

          {startIndex !== null && (
            <FlatList
              ref={listRef}
              data={posts}
              keyExtractor={(p) => p.post_id}
              renderItem={({ item }) => renderPost(item)}
              initialScrollIndex={Math.min(startIndex, Math.max(posts.length - 1, 0))}
              onScrollToIndexFailed={(info) => {
                // Posts have different heights, so jump close first, then exactly
                listRef.current?.scrollToOffset({ offset: info.averageItemLength * info.index, animated: false });
                setTimeout(() => listRef.current?.scrollToIndex({ index: info.index, animated: false }), 120);
              }}
              contentContainerStyle={{ paddingBottom: insets.bottom + 30 }}
              showsVerticalScrollIndicator={false}
            />
          )}
        </View>

        <CommentsSheet
          post={byId(commentsId)}
          onClose={() => setCommentsId(null)}
          onCountChange={(id, delta) =>
            update(id, (x) => ({ ...x, comment_count: Math.max(x.comment_count + delta, 0) }))
          }
        />

        <LikesSheet post={byId(likesId)} onClose={() => setLikesId(null)} />

        {/* ---------- ⋯ Post options ---------- */}
        <Modal visible={!!optionsFor} transparent animationType="slide" onRequestClose={() => setOptionsFor(null)}>
          <Pressable style={styles.sheetOverlay} onPress={() => setOptionsFor(null)}>
            <Pressable style={[styles.sheet, { paddingBottom: insets.bottom + 16 }]} onPress={() => {}}>
              <View style={styles.sheetHandle} />
              {isOwner ? (
                <Pressable
                  style={({ pressed }) => [styles.optionRow, pressed && { backgroundColor: '#FEF2F2' }]}
                  onPress={() => {
                    const id = optionsFor?.post_id ?? null;
                    setOptionsFor(null);
                    setTimeout(() => setDeleteId(id), 250);
                  }}
                >
                  <Ionicons name="trash-outline" size={21} color={COLORS.danger} />
                  <Text style={[styles.optionText, { color: COLORS.danger }]}>Delete post</Text>
                </Pressable>
              ) : (
                <Pressable
                  style={({ pressed }) => [styles.optionRow, pressed && { backgroundColor: '#FFFBEB' }]}
                  onPress={() => {
                    const post = optionsFor;
                    setOptionsFor(null);
                    setTimeout(() => setReportPost(post), 250);
                  }}
                >
                  <Ionicons name="flag-outline" size={21} color={COLORS.danger} />
                  <Text style={[styles.optionText, { color: COLORS.danger }]}>Report post</Text>
                </Pressable>
              )}
              <Pressable
                style={({ pressed }) => [styles.optionRow, pressed && { backgroundColor: '#F6F3FF' }]}
                onPress={() => {
                  const post = optionsFor;
                  setOptionsFor(null);
                  if (post) setTimeout(() => setLikesId(post.post_id), 250);
                }}
              >
                <Ionicons name="heart-outline" size={21} color={COLORS.text} />
                <Text style={styles.optionText}>See who liked</Text>
              </Pressable>
              <Pressable style={styles.optionCancel} onPress={() => setOptionsFor(null)}>
                <Text style={styles.optionCancelText}>Cancel</Text>
              </Pressable>
            </Pressable>
          </Pressable>
        </Modal>

        <ReportSheet
          visible={!!reportPost}
          userId={reportPost ? ownerId : null}
          username={owner?.username}
          onClose={() => setReportPost(null)}
        />

        <ConfirmDialog
          visible={!!deleteId}
          title="Delete post?"
          message="This photo and its comments will be removed."
          busy={deleting}
          onCancel={() => setDeleteId(null)}
          onConfirm={deletePost}
        />
      </Modal>
    </View>
  );
}

// ---------- Who liked this post ----------
function LikesSheet({ post, onClose }: { post: Post | null; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const [likers, setLikers] = useState<Liker[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!post) return;
    (async () => {
      setLoading(true);
      const { data, error } = await supabase.rpc('get_post_likes', { p_post: post.post_id });
      if (error) console.log('Likes error:', error);
      setLikers((data ?? []) as Liker[]);
      setLoading(false);
    })();
  }, [post?.post_id, post?.like_count]);

  return (
    <Modal visible={!!post} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.sheetOverlay} onPress={onClose}>
        <Pressable style={[styles.sheet, { paddingBottom: insets.bottom + 16 }]} onPress={() => {}}>
          <View style={styles.sheetHandle} />
          <Text style={styles.sheetTitle}>Likes</Text>
          {loading ? (
            <View style={{ marginVertical: 28, alignItems: 'center' }}><Dots /></View>
          ) : (
            <ScrollView style={{ maxHeight: 380 }} showsVerticalScrollIndicator={false}>
              {likers.map((u) => (
                <View key={u.user_id} style={styles.likerRow}>
                  {u.profile_photo ? (
                    <Image source={{ uri: u.profile_photo }} style={styles.commentAvatar} />
                  ) : (
                    <View style={[styles.commentAvatar, styles.commentAvatarEmpty]}>
                      <Ionicons name="person" size={14} color={COLORS.muted} />
                    </View>
                  )}
                  <Text style={styles.likerName}>{u.username ?? 'Traveller'}</Text>
                  <Ionicons name="heart" size={16} color={COLORS.love} />
                </View>
              ))}
            </ScrollView>
          )}
        </Pressable>
      </Pressable>
    </Modal>
  );
}

// ---------- Comments ----------
function CommentsSheet({
  post,
  onClose,
  onCountChange,
}: {
  post: Post | null;
  onClose: () => void;
  onCountChange: (postId: string, delta: number) => void;
}) {
  const insets = useSafeAreaInsets();
  const [comments, setComments] = useState<Comment[]>([]);
  const [loading, setLoading] = useState(false);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [keyboard, setKeyboard] = useState(0);

  // Push the comment box above the keyboard
  useEffect(() => {
    const showEvt = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvt = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const s1 = Keyboard.addListener(showEvt, (e) => setKeyboard(e.endCoordinates.height));
    const s2 = Keyboard.addListener(hideEvt, () => setKeyboard(0));
    return () => {
      s1.remove();
      s2.remove();
    };
  }, []);

  const load = async (postId: string) => {
    setLoading(true);
    const { data, error } = await supabase.rpc('get_comments', { p_post: postId });
    if (error) console.log('Comments error:', error);
    setComments((data ?? []) as Comment[]);
    setLoading(false);
  };

  useEffect(() => {
    if (post) load(post.post_id);
    else {
      setComments([]);
      setText('');
      setError('');
    }
  }, [post?.post_id]);

  const send = async () => {
    if (!post) return;
    const body = text.trim();
    if (!body) return;
    setError('');
    setSending(true);
    const { error } = await supabase.rpc('add_comment', { p_post: post.post_id, p_body: body });
    setSending(false);
    if (error) {
      setError(error.message);
      return;
    }
    setText('');
    onCountChange(post.post_id, 1);
    load(post.post_id);
  };

  const remove = (c: Comment) => {
    if (!post) return;
    Alert.alert('Delete comment?', 'This comment will be removed.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          const { error } = await supabase.rpc('delete_comment', { p_comment: c.comment_id });
          if (error) {
            Alert.alert('Could not delete', error.message);
            return;
          }
          setComments((list) => list.filter((x) => x.comment_id !== c.comment_id));
          onCountChange(post.post_id, -1);
        },
      },
    ]);
  };

  return (
    <Modal visible={!!post} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.sheetOverlay} onPress={onClose}>
        <Pressable
          style={[styles.sheet, { paddingBottom: keyboard > 0 ? keyboard + 12 : insets.bottom + 12 }]}
          onPress={() => {}}
        >
          <View style={styles.sheetHandle} />
          <Text style={styles.sheetTitle}>Comments</Text>

          {loading ? (
            <View style={{ marginVertical: 28, alignItems: 'center' }}><Dots /></View>
          ) : comments.length === 0 ? (
            <View style={styles.noComments}>
              <Ionicons name="chatbubbles-outline" size={26} color={COLORS.muted} />
              <Text style={styles.emptyText}>No comments yet.</Text>
            </View>
          ) : (
            <ScrollView
              style={{ maxHeight: keyboard > 0 ? 200 : 360 }}
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
            >
              {comments.map((c) => (
                <View key={c.comment_id} style={styles.commentRow}>
                  {c.profile_photo ? (
                    <Image source={{ uri: c.profile_photo }} style={styles.commentAvatar} />
                  ) : (
                    <View style={[styles.commentAvatar, styles.commentAvatarEmpty]}>
                      <Ionicons name="person" size={14} color={COLORS.muted} />
                    </View>
                  )}
                  <View style={{ flex: 1 }}>
                    <View style={styles.commentHead}>
                      <Text style={styles.commentName}>{c.username ?? 'Traveller'}</Text>
                      <Text style={styles.commentTime}>{timeAgo(c.created_at)}</Text>
                    </View>
                    <Text style={styles.commentBody}>{c.body}</Text>
                  </View>
                  {c.can_delete && (
                    <Pressable onPress={() => remove(c)} hitSlop={8} style={{ paddingTop: 2 }}>
                      <Ionicons name="trash-outline" size={16} color={COLORS.muted} />
                    </Pressable>
                  )}
                </View>
              ))}
            </ScrollView>
          )}

          {error ? <Text style={styles.errorText}>{error}</Text> : null}

          <View style={styles.inputRow}>
            <TextInput
              style={styles.input}
              value={text}
              onChangeText={(t) => setText(t.slice(0, COMMENT_MAX))}
              placeholder="Add a comment..."
              placeholderTextColor={COLORS.muted}
              multiline
            />
            <Pressable
              style={[styles.sendBtn, (!text.trim() || sending) && { opacity: 0.5 }]}
              onPress={send}
              disabled={!text.trim() || sending}
            >
              {sending ? (
                <ActivityIndicator color="#FFFFFF" size="small" />
              ) : (
                <Ionicons name="send" size={17} color="#FFFFFF" />
              )}
            </Pressable>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: GAP },
  empty: { alignItems: 'center', paddingVertical: 30, gap: 6 },
  emptyText: { fontSize: 14, color: COLORS.muted, textAlign: 'center' },

  // Grid tile
  tileLikes: {
    position: 'absolute',
    left: 6,
    bottom: 6,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: 'rgba(27,26,46,0.45)',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 999,
  },
  tileLikesText: { color: '#FFFFFF', fontSize: 11, fontWeight: '700' },

  // Full-screen posts
  postsHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingHorizontal: 16,
    paddingBottom: 12,
    borderBottomWidth: 1.5,
    borderBottomColor: COLORS.border,
  },
  backBtn: { width: 40, height: 40, borderRadius: 20, backgroundColor: C.field, alignItems: 'center', justifyContent: 'center' },
  postsSmall: { fontSize: 12, color: COLORS.muted, fontWeight: '600' },
  postsTitle: { fontSize: 18, fontWeight: '800', color: COLORS.text },
  post: { paddingBottom: 18 },
  postHead: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 10 },
  postAvatar: { width: 34, height: 34, borderRadius: 17 },
  postName: { flex: 1, fontSize: 14, fontWeight: '800', color: COLORS.text },
  postImage: { width: '100%', aspectRatio: 1, backgroundColor: C.field },
  postBody: { paddingHorizontal: 14, paddingTop: 10 },
  actionRow: { flexDirection: 'row', alignItems: 'center', gap: 18, paddingBottom: 2 },
  actionBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, padding: 2 },
  caption: { fontSize: 14, color: COLORS.text, lineHeight: 20, marginTop: 6 },
  date: { fontSize: 11, color: COLORS.muted, marginTop: 6 },
  likesText: { fontSize: 14, fontWeight: '800', color: COLORS.text, marginTop: 10 },
  likerRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8 },
  likerName: { flex: 1, fontSize: 14, fontWeight: '700', color: COLORS.text },
  viewComments: { fontSize: 13, color: COLORS.muted, fontWeight: '600', marginTop: 6 },

  // ⋯ options sheet
  optionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingVertical: 14,
    paddingHorizontal: 10,
    borderRadius: 16,
  },
  optionText: { fontSize: 16, fontWeight: '600', color: COLORS.text },
  optionCancel: {
    marginTop: 10,
    backgroundColor: C.field,
    borderRadius: 999,
    paddingVertical: 14,
    alignItems: 'center',
  },
  optionCancelText: { fontSize: 15, fontWeight: '700', color: COLORS.text },

  // Comments sheet
  sheetOverlay: { flex: 1, backgroundColor: 'rgba(27,26,46,0.4)', justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 30,
    borderTopRightRadius: 30,
    paddingHorizontal: 16,
    paddingTop: 10,
  },
  sheetHandle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: COLORS.border,
    alignSelf: 'center',
    marginBottom: 12,
  },
  sheetTitle: { fontSize: 17, fontWeight: '800', color: COLORS.text, marginBottom: 8, textAlign: 'center' },
  noComments: { alignItems: 'center', gap: 6, paddingVertical: 24 },
  commentRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, paddingVertical: 8 },
  commentAvatar: { width: 34, height: 34, borderRadius: 17 },
  commentAvatarEmpty: { backgroundColor: COLORS.primaryLight, alignItems: 'center', justifyContent: 'center' },
  commentHead: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  commentName: { fontSize: 13, fontWeight: '800', color: COLORS.text },
  commentTime: { fontSize: 11, color: COLORS.muted },
  commentBody: { fontSize: 14, color: COLORS.text, lineHeight: 20, marginTop: 2 },
  errorText: { color: COLORS.danger, fontSize: 13, marginTop: 6 },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
    marginTop: 10,
    borderTopWidth: 1.5,
    borderTopColor: COLORS.border,
    paddingTop: 12,
  },
  input: {
    flex: 1,
    backgroundColor: C.field,
    borderRadius: 22,
    paddingHorizontal: 14,
    paddingVertical: 10,
    maxHeight: 100,
    fontSize: 15,
    color: COLORS.text,
  },
  sendBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: COLORS.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
});