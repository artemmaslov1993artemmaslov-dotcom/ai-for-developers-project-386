import { Anchor, Button, Center, Container, Stack, Text, Title } from '@mantine/core'
import { Link, Route, Routes } from 'react-router-dom'

function HomePage() {
  return (
    <Center mih="100vh">
      <Container size="sm" py="xl">
        <Stack align="center" gap="lg">
          <Title order={1} ta="center">
            Календарь звонков
          </Title>
          <Text size="lg" c="dimmed" ta="center">
            Создавайте мероприятия, делитесь ссылкой и собирайте участников в одном месте.
          </Text>
          <Button component={Link} to="/events/new" size="lg">
            Создать мероприятие
          </Button>
        </Stack>
      </Container>
    </Center>
  )
}

function NewEventPage() {
  return (
    <Container size="sm" py="xl">
      <Title order={1}>Новое мероприятие</Title>
    </Container>
  )
}

function NotFoundPage() {
  return (
    <Center mih="100vh">
      <Container size="sm" py="xl">
        <Stack align="center" gap="lg">
          <Title order={1}>Страница не найдена</Title>
          <Anchor component={Link} to="/">
            На главную
          </Anchor>
        </Stack>
      </Container>
    </Center>
  )
}

function App() {
  return (
    <Routes>
      <Route path="/" element={<HomePage />} />
      <Route path="/events/new" element={<NewEventPage />} />
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  )
}

export default App
