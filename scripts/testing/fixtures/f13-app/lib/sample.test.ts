// A test file: the contract reader leaves it out.
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- a stand-in client for the parser, never run
declare const supabase: () => any;
await supabase().rpc('only_in_tests');
