export default function ClosesUnavailable({ retry }: { retry: () => void }) {
  return (
    <>
      <p role="status">Stored daily prices are unavailable right now.</p>
      <button type="button" onClick={retry}>Try again</button>
    </>
  );
}
