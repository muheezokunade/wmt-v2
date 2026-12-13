// A test file: the contract reader leaves it out.
declare const supabase: () => any;
await supabase().rpc('only_in_tests');
