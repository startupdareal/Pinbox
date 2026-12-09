/** Stand-in for a screen that a later task builds. Removed once every screen exists. */
export function PagePlaceholder({ title, task }: { title: string; task: string }) {
  return (
    <div className="flex flex-col gap-2">
      <h1 className="text-heading-h4">{title}</h1>
      <p className="text-body-m">Esta tela chega na tarefa {task}.</p>
    </div>
  );
}
